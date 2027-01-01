import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseFixture, type FixtureRow, type QueryRecord } from '@/lib/dashboard/__fixtures__/supabaseFixture'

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

let fixture: ReturnType<typeof createSupabaseFixture>
let nextEventId = 1

function evRow(
  userId: number,
  timestamp: string,
  domain: string,
  activeMs: number,
  visits = 0
): FixtureRow {
  return {
    id: nextEventId++,
    user_id: userId,
    timestamp,
    domain,
    active_ms: activeMs,
    total_ms: activeMs,
    visits
  }
}

function analyticsUrl(query = ''): string {
  return `http://localhost:3217/api/user/analytics${query}`
}

beforeEach(() => {
  fixture = createSupabaseFixture()
  nextEventId = 1
  dbHolder.supabase = fixture.supabase
  sessionMock.mockReset()
  sessionMock.mockResolvedValue({ ok: true, userId: 7 })
})

describe('GET /api/user/analytics', () => {
  it('returns 401 when logged out', async () => {
    sessionMock.mockResolvedValueOnce({ ok: false, status: 401, error: 'Unauthorized' })
    const res = await GET(new NextRequest(analyticsUrl('?range=30d&tz=UTC')))
    expect(res.status).toBe(401)
  })

  it('returns 400 on a bad range', async () => {
    for (const range of ['bad', '1y', '365d', '30D', '']) {
      const res = await GET(new NextRequest(analyticsUrl(`?range=${encodeURIComponent(range)}`)))
      expect(res.status).toBe(400)
      const body = await res.json()
      expect(body.success).toBe(false)
    }
  })

  it('defaults range to 30d and sets private no-store caching', async () => {
    const res = await GET(new NextRequest(analyticsUrl('?tz=UTC')))
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.range.key).toBe('30d')
    expect(body.range.days).toBe(30)
    expect(body.daily).toHaveLength(30)
    expect(body.timezone).toBe('UTC')
    expect(body.timezoneSource).toBe('query')
    expect(body.otherTools).toBeNull()
  })

  it('includes otherTools when more tools exist than tools list entries', async () => {
    const { TOOL_TAXONOMY } = await import('@/lib/toolTaxonomy')
    const { resolveToolName } = await import('@/lib/toolNames')
    const names = new Set<string>()
    const domains: string[] = []
    for (const d of Object.keys(TOOL_TAXONOMY)) {
      if (names.has(resolveToolName(d))) continue
      names.add(resolveToolName(d))
      domains.push(d)
      if (domains.length >= 23) break
    }
    expect(domains).toHaveLength(23)

    const todayStr = new Date().toISOString().slice(0, 10)
    const baseMs = Date.parse(`${todayStr}T00:02:00.000Z`)
    fixture.state.tables.events_raw = domains.map((domain, i) => ({
      id: i + 1,
      user_id: 7,
      timestamp: new Date(baseMs + i * 11 * 60_000).toISOString(),
      domain,
      active_ms: 30_000 + i * 1_000,
      total_ms: 40_000 + i * 1_000,
      visits: 0
    }))
    fixture.state.tables.usage_sessions = []

    const res = await GET(new NextRequest(analyticsUrl('?range=7d&tz=UTC')))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.otherTools).not.toBeNull()
    expect(Object.keys(body.otherTools)).toEqual([
      'count',
      'score',
      'sharePct',
      'activeMs',
      'visits',
      'sessions'
    ])
    expect(body.otherTools.count).toBe(3)
    expect(body.otherTools.score).toBeGreaterThanOrEqual(0)
    expect(body.otherTools.sharePct).toBeGreaterThanOrEqual(0)
  })

  it('ignores userId query param and only ever reads/returns the session user', async () => {
    // Seed session user 7 on grok.com and user 42 on cursor.com heavily.
    const today = new Date().toISOString().slice(0, 10)
    const tsForToday = `${today}T11:00:00.000Z`

    fixture.state.tables.events_raw = [
      evRow(7, tsForToday, 'grok.com', 120_000),
      evRow(42, tsForToday, 'cursor.com', 9_000_000)
    ]
    fixture.state.tables.user_devices = [
      { user_id: 7, device_uuid: 'dev7', timezone: 'UTC', is_active: true, last_sync_at: tsForToday },
      { user_id: 42, device_uuid: 'dev42', timezone: 'America/New_York', is_active: true, last_sync_at: tsForToday }
    ]
    fixture.state.tables.usage_sessions = []
    fixture.state.tables.agent_usage_daily = [
      {
        user_id: 42,
        date: today,
        client_id: 'r4',
        input_tokens: 100,
        output_tokens: 50,
        cache_creation_tokens: 0,
        cache_read_tokens: 10,
        total_tokens: 150,
        cost_usd: 0.5,
        agents: ['other-agent'],
        models: ['other-model'],
        timezone: 'America/New_York',
        cli_version: '1.0.0',
        ingested_at: tsForToday
      }
    ]

    const res = await GET(new NextRequest(analyticsUrl('?range=7d&tz=UTC&userId=42')))
    expect(res.status).toBe(200)
    const body = await res.json()

    const toolNames = (body.tools as Array<{ name: string }>).map((t) => t.name)
    expect(toolNames).toContain('Grok')
    expect(toolNames).not.toContain('Cursor')
    expect(body.tokens).toBeNull()

    // Verify every user-data query filter on id used user_id = 7 (never 42).
    const eqCalls = (fixture.state.calls as QueryRecord[]).filter(
      (call) => call.op === 'eq' && (call.column === 'user_id')
    )
    expect(eqCalls.length).toBeGreaterThan(0)
    expect(eqCalls.every((call) => call.value === 7)).toBe(true)
    expect(eqCalls.some((call) => call.value === 42)).toBe(false)
  })

  it('falls back gracefully when tz query param is bogus (uses device or UTC, not 400)', async () => {
    const ts = '2027-01-02T12:00:00.000Z'
    fixture.state.tables.user_devices = [
      { user_id: 7, device_uuid: 'd7', timezone: 'Asia/Manila', is_active: true, last_sync_at: ts }
    ]
    const res = await GET(new NextRequest(analyticsUrl('?range=7d&tz=Not/AZone')))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.timezone).toBe('Asia/Manila')
    expect(body.timezoneSource).toBe('device')
  })

  it('includes live sessions for uncovered days via merged data and rollup for older days', async () => {
    // Build a fixed 7d window ending local UTC date for deterministic bucketing:
    // queries route with now = real Date.now(); seed an event on today and check daily ends today in UTC.
    const now = new Date()
    const todayStr = now.toISOString().slice(0, 10)
    fixture.state.tables.events_raw = [
      evRow(7, `${todayStr}T01:30:00.000Z`, 'grok.com', 60_000),
      evRow(7, `${todayStr}T01:32:00.000Z`, 'grok.com', 60_000)
    ]
    const res = await GET(new NextRequest(analyticsUrl('?range=7d&tz=UTC')))
    expect(res.status).toBe(200)
    const body = await res.json()
    const lastDay = body.daily[body.daily.length - 1]
    expect(lastDay.date).toBe(todayStr)
    expect(lastDay.activeMs).toBe(120_000)
    expect(lastDay.sessions).toBe(1)
  })
})
