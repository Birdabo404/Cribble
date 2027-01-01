import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseFixture, type FixtureRow, type QueryRecord } from '@/lib/dashboard/__fixtures__/supabaseFixture'

const { sessionMock, dbHolder, distributedLimitMock, localLimitMock } = vi.hoisted(() => ({
  sessionMock: vi.fn(),
  dbHolder: { supabase: null as SupabaseClient | null },
  distributedLimitMock: vi.fn(),
  localLimitMock: vi.fn()
}))

vi.mock('@/lib/sessionAuth', () => ({
  getSessionUserId: sessionMock
}))

vi.mock('@/lib/supabaseServer', () => ({
  createServiceClient: () => dbHolder.supabase
}))

vi.mock('@/lib/rateLimit', () => ({
  checkDistributedRateLimit: distributedLimitMock,
  checkRateLimit: localLimitMock,
  createRateLimitResponse: (result: {
    limit: number
    remaining: number
    resetTime: number
    retryAfter?: number
  }) => {
    const headers = new Headers({
      'X-RateLimit-Limit': String(result.limit),
      'X-RateLimit-Remaining': String(result.remaining),
      'X-RateLimit-Reset': new Date(result.resetTime).toISOString()
    })
    if (result.retryAfter) headers.set('Retry-After', String(result.retryAfter))
    return headers
  },
  rateLimitConfigs: {
    analyticsExport: { windowMs: 600_000, maxRequests: 10 },
    api: { windowMs: 60_000, maxRequests: 60 }
  }
}))

vi.mock('@/lib/eventsIdentity', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/eventsIdentity')>()
  return {
    ...actual,
    getEventsIdentityColumn: async () => 'user_id'
  }
})

import { GET } from './route'
import { DAILY_CSV_HEADER_ROW } from '@/lib/dashboard/csv'

let fixture: ReturnType<typeof createSupabaseFixture>
let nextRowId = 1

function evRow(userId: number, timestamp: string, domain: string, activeMs: number): FixtureRow {
  return {
    id: nextRowId++,
    user_id: userId,
    timestamp,
    domain,
    active_ms: activeMs,
    total_ms: activeMs,
    visits: 0
  }
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = []
  let current = ''
  let quoted = false
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"'
          i += 1
        } else quoted = false
      } else current += ch
    } else if (ch === '"') {
      quoted = true
    } else if (ch === ',') {
      cells.push(current)
      current = ''
    } else current += ch
  }
  cells.push(current)
  return cells
}

const URL_BASE = 'http://localhost:3217/api/user/analytics/export'

beforeEach(() => {
  fixture = createSupabaseFixture()
  nextRowId = 1
  dbHolder.supabase = fixture.supabase
  sessionMock.mockReset().mockResolvedValue({ ok: true, userId: 7 })
  distributedLimitMock.mockReset().mockResolvedValue({
    success: true,
    limit: 10,
    remaining: 9,
    resetTime: Date.now() + 600_000
  })
  localLimitMock.mockReset().mockResolvedValue({
    success: true,
    limit: 10,
    remaining: 9,
    resetTime: Date.now() + 600_000
  })
  fixture.state.tables.usage_sessions = []
})

describe('GET /api/user/analytics/export', () => {
  it('returns 401 when logged out', async () => {
    sessionMock.mockResolvedValue({ ok: false, status: 401, error: 'Unauthorized' })
    const res = await GET(new NextRequest(`${URL_BASE}?range=7d&tz=UTC`))
    expect(res.status).toBe(401)
    expect(distributedLimitMock).not.toHaveBeenCalled()
  })

  it('returns 429 with rate limit headers when rate limited', async () => {
    distributedLimitMock.mockResolvedValueOnce({
      success: false,
      limit: 10,
      remaining: 0,
      resetTime: Date.now() + 120_000,
      retryAfter: 120
    })
    const res = await GET(new NextRequest(`${URL_BASE}?range=7d&tz=UTC`))
    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toBe('120')
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
  })

  it('returns correct headers, header row, zero-filled days and empty CLI columns when no CLI data', async () => {
    const res = await GET(new NextRequest(`${URL_BASE}?range=7d&tz=UTC&userId=999`))
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('text/csv; charset=utf-8')
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')

    const disposition = res.headers.get('Content-Disposition') ?? ''
    expect(disposition).toMatch(/^attachment; filename="cribble-usage-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.csv"$/)

    const csv = await res.text()
    const lines = csv.split('\n')
    expect(lines[0]).toBe(DAILY_CSV_HEADER_ROW)
    expect(lines).toHaveLength(8) // 7 days + header

    const parsed = parseCsvLine(lines[1])
    expect(parsed).toHaveLength(9)
    expect(parsed.slice(1, 6)).toEqual(['0', '0', '0', '0', '0'])
    expect(parsed[7]).toBe('')
    expect(parsed[8]).toBe('')
  })

  it('includes only the session user rows and token data and escapes CSV properly', async () => {
    const now = new Date()
    const todayTs = now.toISOString().slice(0, 10)
    fixture.state.tables.events_raw = [
      evRow(7, `${todayTs}T03:00:00.000Z`, 'grok.com', 600_000),
      evRow(42, `${todayTs}T03:00:00.000Z`, 'cursor.com', 50_000_000)
    ]
    fixture.state.tables.agent_usage_daily = [
      {
        user_id: 7,
        date: todayTs,
        client_id: 'c7',
        input_tokens: 100,
        output_tokens: 50,
        cache_creation_tokens: 0,
        cache_read_tokens: 25,
        total_tokens: 175,
        cost_usd: '0.42',
        agents: ['claude-code'],
        models: ['claude-opus'],
        timezone: 'UTC',
        cli_version: '1.2.0',
        ingested_at: now.toISOString()
      },
      {
        user_id: 42,
        date: todayTs,
        client_id: 'c42',
        input_tokens: 99_999_999,
        output_tokens: 1,
        cache_creation_tokens: 0,
        cache_read_tokens: 1,
        total_tokens: 100_000_000,
        cost_usd: '9999.99',
        agents: ['other-cli'],
        models: ['other-model'],
        timezone: 'UTC',
        cli_version: '1.0.0',
        ingested_at: now.toISOString()
      }
    ]

    const res = await GET(new NextRequest(`${URL_BASE}?range=7d&tz=UTC&userId=42`))
    expect(res.status).toBe(200)
    const csv = await res.text()
    expect(csv).not.toContain('100000000')
    expect(csv).not.toContain('9999.99')

    const lines = csv.split('\n')
    expect(lines).toHaveLength(8)
    const lastRow = parseCsvLine(lines[lines.length - 1])
    expect(lastRow[7]).toBe('175')
    expect(lastRow[8]).toBe('0.42')
    expect(lastRow[6]).toBe('Grok')

    // All data rows are well-formed RFC CSV strings with matching column counts.
    for (const line of lines.slice(1)) {
      expect(parseCsvLine(line)).toHaveLength(9)
    }

    const eqCalls = (fixture.state.calls as QueryRecord[]).filter(
      (call) => call.op === 'eq' && call.column === 'user_id'
    )
    expect(eqCalls.length).toBeGreaterThan(0)
    expect(eqCalls.every((call) => call.value === 7)).toBe(true)
  })

  it('returns 400 when range is invalid on export too', async () => {
    const res = await GET(new NextRequest(`${URL_BASE}?range=nope&tz=UTC`))
    expect(res.status).toBe(400)
  })
})
