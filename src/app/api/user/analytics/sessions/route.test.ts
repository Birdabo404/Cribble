import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  createSupabaseFixture,
  type FixtureRow,
  type QueryRecord
} from '@/lib/dashboard/__fixtures__/supabaseFixture'

const { sessionMock, dbHolder } = vi.hoisted(() => ({
  sessionMock: vi.fn(),
  dbHolder: { supabase: null as SupabaseClient | null }
}))

vi.mock('@/lib/sessionAuth', () => ({
  getSessionUserId: sessionMock
}))

vi.mock('@/lib/supabaseServer', () => ({
  createServiceClient: () => dbHolder.supabase
}))

vi.mock('@/lib/eventsIdentity', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/eventsIdentity')>()
  return {
    ...actual,
    getEventsIdentityColumn: async () => 'user_id'
  }
})

import { GET } from './route'
import { GET as getAnalyticsSummary } from '../route'

interface PaginatedTestBody {
  total: number
  sessions: Array<{ domain: string; startedAt: string; endedAt: string }>
  nextCursor: string | null
}

let fixture: ReturnType<typeof createSupabaseFixture>
let nextId = 1

function addRawEvent(
  userId: number,
  timestampMs: number,
  domain: string,
  activeMs = 30_000
): void {
  const row: FixtureRow = {
    id: nextId++,
    user_id: userId,
    timestamp: new Date(timestampMs).toISOString(),
    domain,
    active_ms: activeMs,
    total_ms: activeMs + 5_000,
    visits: 0
  }
  fixture.state.tables.events_raw = fixture.state.tables.events_raw ?? []
  fixture.state.tables.events_raw.push(row)
}

function addStoredSession(
  userId: number,
  startMs: number,
  domain: string,
  activeMs = 60_000,
  steps = 10
): void {
  // Build stored row consistent with sessionsToUsageRows over same domain ticks.
  const endMs = startMs + (steps - 1) * 60_000
  fixture.state.tables.usage_sessions = fixture.state.tables.usage_sessions ?? []
  fixture.state.tables.usage_sessions.push({
    user_id: userId,
    domain,
    started_at: new Date(startMs).toISOString(),
    ended_at: new Date(endMs).toISOString(),
    active_ms: activeMs,
    total_ms: Math.max(activeMs, steps * 63_000),
    visits: 0,
    focus_ratio: activeMs / Math.max(activeMs, steps * 63_000)
  })
}

function url(query: string): string {
  return `http://localhost:3217/api/user/analytics/sessions${query}`
}

beforeEach(() => {
  fixture = createSupabaseFixture()
  nextId = 1
  dbHolder.supabase = fixture.supabase
  sessionMock.mockReset()
  sessionMock.mockResolvedValue({ ok: true, userId: 7 })
  fixture.state.tables.usage_sessions = []
  fixture.state.tables.events_raw = []
  fixture.state.tables.user_devices = []
  fixture.state.tables.agent_usage_daily = []
})

const SHARED_DOMAINS = ['claude.ai', 'grok.com', 'chatgpt.com', 'cursor.com', 'kimi.com', 'meta.ai']

describe('GET /api/user/analytics/sessions', () => {
  it('returns 401 when logged out with private no-store', async () => {
    sessionMock.mockResolvedValueOnce({ ok: false, status: 401, error: 'Unauthorized' })
    const res = await GET(new NextRequest(url('?range=30d&tz=UTC')))
    expect(res.status).toBe(401)
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
    expect(fixture.state.calls).toHaveLength(0)
  })

  it('returns newest first, combines rollup and live sessions, and returns contract keys', async () => {
    const now = Date.now() - 600_000
    const boundarySeedStart = now - 12 * 24 * 3_600_000 // 12 days ago
    const olderRollupStart = now - 20 * 24 * 3_600_000 // 20 days ago (inside 30d)

    // Global latest usage_sessions row is 12 days ago, so coverage boundary is
    // 12 days ago -> days after it are uncovered and must come from raw events.
    addStoredSession(7, boundarySeedStart, 'grok.com', 60_000)
    addStoredSession(7, olderRollupStart, 'claude.ai', 90_000)
    // Old raw events for the covered days must not duplicate stored rollup.
    addRawEvent(7, boundarySeedStart, 'grok.com', 60_000)
    addRawEvent(7, boundarySeedStart + 60_000, 'grok.com', 60_000)

    // Live activity today (well after coverage boundary).
    const liveTodayStart = now
    addRawEvent(7, liveTodayStart, 'cursor.com', 40_000)
    addRawEvent(7, liveTodayStart + 60_000, 'cursor.com', 40_000)

    const res = await GET(new NextRequest(url('?range=30d&tz=UTC&limit=20')))
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
    const body = await res.json()
    expect(Object.keys(body)).toEqual(['success', 'sessions', 'total', 'nextCursor'])
    expect(body.success).toBe(true)
    expect(body.total).toBe(3)
    expect(body.nextCursor).toBeNull()
    expect(body.sessions).toHaveLength(3)

    const sources = body.sessions.map((s: { source: string }) => s.source)
    expect(sources).toContain('live')
    expect(sources).toContain('rollup')

    // Newest first (today's live cursor.com session first, then 12d ago, then 20d ago).
    expect(body.sessions[0].domain).toBe('cursor.com')
    expect(body.sessions[0].source).toBe('live')
    expect(body.sessions[0].tool).toBe('Cursor')
    expect(typeof body.sessions[0].startedAt).toBe('string')
    expect(typeof body.sessions[0].endedAt).toBe('string')
    expect(body.sessions.every((s: { wallMs: number }) => typeof s.wallMs === 'number')).toBe(true)
    expect(body.sessions[2].source).toBe('rollup')
    expect(Date.parse(body.sessions[0].startedAt)).toBeGreaterThan(Date.parse(body.sessions[1].startedAt))
    expect(Date.parse(body.sessions[1].startedAt)).toBeGreaterThan(Date.parse(body.sessions[2].startedAt))
  })

  it('pages stably with duplicate start times (no skips or repeats) via limit and cursor', async () => {
    const base = Date.now() - 3 * 24 * 3_600_000 // 3 days ago relative to timezone UTC window
    // Put groups well inside a single UTC day so all are inside range window locally:
    const dayStart = (() => {
      const d = new Date(base)
      return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 1, 0, 0)
    })()

    // 6 batches of 6 parallel domains at identical timestamps = 36 distinct sessions
    // arranged in 6 identical-start time clusters.
    for (let batch = 0; batch < 6; batch += 1) {
      const start = dayStart + batch * 4 * 3_600_000
      for (const domain of SHARED_DOMAINS) {
        addRawEvent(7, start, domain, 45_000)
        addRawEvent(7, start + 60_000, domain, 45_000)
      }
    }

    // First page defaults to limit 8 with total 36 and nextCursor non-null.
    const firstRes = await GET(new NextRequest(url('?range=30d&tz=UTC')))
    const firstBody = await firstRes.json()
    expect(firstBody.sessions).toHaveLength(8)
    expect(firstBody.total).toBe(36)
    expect(typeof firstBody.nextCursor).toBe('string')

    // Walk pages of 3 and compare against a single 50-item page over identical data.
    const oneShot = await (await GET(new NextRequest(url('?range=30d&tz=UTC&limit=50')))).json()
    expect(oneShot.sessions).toHaveLength(36)
    expect(oneShot.nextCursor).toBeNull()
    const oneShotKeys = oneShot.sessions.map(
      (s: { domain: string; startedAt: string; endedAt: string }) =>
        `${s.domain}|${s.startedAt}|${s.endedAt}`
    )

    const collected: string[] = []
    const startedAts: string[] = []
    let cursor: string | null = null
    let pageCount = 0
    while (true) {
      const cursorPart = cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''
      const pageUrl: string = `${url('?range=30d&tz=UTC&limit=3')}${cursorPart}`
      const page: PaginatedTestBody = await (await GET(new NextRequest(pageUrl))).json()
      pageCount += 1
      expect(page.total).toBe(36)
      expect(page.sessions.length).toBeLessThanOrEqual(3)
      for (const s of page.sessions) {
        collected.push(`${s.domain}|${s.startedAt}|${s.endedAt}`)
        startedAts.push(s.startedAt)
      }
      if (page.nextCursor === null) break
      expect(pageCount).toBeLessThan(20)
      cursor = page.nextCursor
    }

    expect(pageCount).toBe(12)
    expect(collected).toEqual(oneShotKeys)
    expect(new Set(collected).size).toBe(36)
    expect(collected).toHaveLength(36)

    const parsedTimes = startedAts.map((t) => Date.parse(t))
    for (let i = 1; i < parsedTimes.length; i += 1) {
      expect(parsedTimes[i]).toBeLessThanOrEqual(parsedTimes[i - 1])
    }
  })

  it('caps maximum page size at 50 sessions even when limit=500 is requested', async () => {
    const d = new Date(Date.now() - 24 * 3_600_000)
    const dayStart = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 6, 0, 0)
    for (let idx = 0; idx < 55; idx += 1) {
      addRawEvent(7, dayStart, `tool-${idx}.com`, 12_000)
    }
    const capRes = await (await GET(new NextRequest(url('?range=30d&tz=UTC&limit=500')))).json()
    expect(capRes.total).toBe(55)
    expect(capRes.sessions).toHaveLength(50)
    expect(capRes.nextCursor).toBeTruthy()

    const secondPageUrl = `${url('?range=30d&tz=UTC&limit=50')}&cursor=${encodeURIComponent(capRes.nextCursor)}`
    const secondPage = await (await GET(new NextRequest(secondPageUrl))).json()
    expect(secondPage.sessions).toHaveLength(5)
    expect(secondPage.nextCursor).toBeNull()
    const firstIds = new Set(capRes.sessions.map((s: { domain: string }) => s.domain))
    for (const s of secondPage.sessions as Array<{ domain: string }>) {
      expect(firstIds.has(s.domain)).toBe(false)
    }
  })

  it('returns only the signed-in user sessions and ignores userId param', async () => {
    const tUser7 = Date.now() - 2 * 3_600_000
    const tOther = Date.now() - 10 * 60_000
    for (const d of ['grok.com', 'claude.ai']) {
      addRawEvent(7, tUser7, d, 20_000)
    }
    // Other user 42 has 40 sessions that would dominate a naive unscoped read.
    for (let i = 0; i < 40; i += 1) {
      addRawEvent(42, tOther + i * 20 * 60_000, 'suno.com', 30_000)
    }
    addStoredSession(42, tOther - 10 * 3_600_000, 'kling.ai', 30_000)

    const res = await GET(new NextRequest(url('?range=30d&tz=UTC&limit=50&userId=42')))
    expect(res.status).toBe(200)
    const body = await res.json()
    const tools = body.sessions.map((s: { tool: string }) => s.tool)
    expect(tools).toContain('Grok')
    expect(tools).toContain('Claude')
    expect(tools).not.toContain('Suno')
    expect(tools).not.toContain('Kling AI')
    expect(body.total).toBe(2)

    const eqCalls = (fixture.state.calls as QueryRecord[]).filter(
      (call) => call.op === 'eq' && call.column === 'user_id' && call.table !== 'user_devices'
    )
    expect(eqCalls.length).toBeGreaterThan(0)
    expect(eqCalls.every((call) => call.value === 7)).toBe(true)
  })

  it('reports the exact same total and current-period session list as /api/user/analytics', async () => {
    const oldStart = Date.now() - 6 * 24 * 3_600_000
    addStoredSession(7, oldStart - 2 * 3_600_000, 'claude.ai', 40_000)
    addStoredSession(7, oldStart - 4 * 24 * 3_600_000, 'grok.com', 30_000)
    for (const offsetH of [1, 10, 26, 50]) {
      const t = Date.now() - offsetH * 3_600_000
      addRawEvent(7, t, 'grok.com', 25_000)
      addRawEvent(7, t + 60_000, 'grok.com', 25_000)
    }

    const summaryUrl = 'http://localhost:3217/api/user/analytics?range=30d&tz=UTC'
    const summaryRes = await getAnalyticsSummary(new NextRequest(summaryUrl))
    const summaryBody = await summaryRes.json()
    const sessionsUrl = url('?range=30d&tz=UTC&limit=50')
    const sessionsRes = await GET(new NextRequest(sessionsUrl))
    const sessionsBody = await sessionsRes.json()

    expect(sessionsBody.total).toBe(summaryBody.kpis.sessions.value)
    expect(summaryBody.kpis.sessions.value).toBeGreaterThan(1)
  })
})
