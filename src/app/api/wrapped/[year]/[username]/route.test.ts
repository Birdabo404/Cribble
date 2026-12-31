import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { serviceMock, computeWrapMock, checkRateLimitMock, state } = vi.hoisted(() => {
  const state = {
    users: [] as Array<Record<string, unknown>>,
    sharing: [] as Array<{
      user_id: number
      leaderboard_enabled: boolean
      consent_version: number | null
    }>,
    sharingError: null as { message: string } | null
  }
  return {
    state,
    serviceMock: vi.fn(),
    computeWrapMock: vi.fn(),
    checkRateLimitMock: vi.fn()
  }
})

vi.mock('@/lib/supabaseServer', () => ({ createServiceClient: serviceMock }))
vi.mock('@/lib/rateLimit', () => ({
  checkRateLimit: checkRateLimitMock,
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
  rateLimitConfigs: { api: { windowMs: 60_000, maxRequests: 60 } }
}))
vi.mock('@/lib/wrapped/computeWrap', () => ({
  WRAP_2026_RANGE: {
    kind: 'year',
    label: '2026',
    start: '2026-01-01',
    end: '2026-12-31'
  },
  computeWrap: computeWrapMock
}))

import { GET } from './route'

const SAMPLE_WRAP = {
  version: 1,
  user: { username: 'birdabo', displayName: 'Bird', avatarUrl: null, isPro: false },
  range: {
    kind: 'year',
    label: '2026',
    start: '2026-01-01',
    end: '2026-12-31',
    timezone: 'UTC',
    trackedSince: '2026-07-15'
  },
  totals: { activeMs: 1_000, activeDays: 10, sessions: 5, visits: 20 },
  topTools: [],
  busiestDay: null,
  longestStreak: null,
  peakHour: 14,
  tokens: null,
  rank: { position: 2, outOf: 100, percentile: 99 },
  daily: [],
  persona: 'explorer',
  empty: false
}

const TOKEN_BURNER_WRAP = {
  ...SAMPLE_WRAP,
  busiestDay: { date: '2026-07-15', activeMs: 1_000, tokens: 60_000_000 },
  peakHour: 23,
  tokens: {
    total: 80_000_000,
    costUsd: 42.5,
    topModel: 'claude-sonnet-4',
    topAgent: 'Claude Code'
  },
  daily: [
    { date: '2026-07-15', activeMs: 1_000, tokens: 60_000_000 },
    { date: '2026-07-16', activeMs: 0, tokens: 20_000_000 }
  ],
  persona: 'token-burner' as const
}

const ilikeCalls: Array<{ column: string; value: string }> = []

function makeSupabaseMock() {
  return {
    from: (table: string) => {
      if (table === 'agent_usage_sharing') {
        let matched = [...state.sharing]
        const builder = {
          select: () => builder,
          eq: (column: string, value: unknown) => {
            if (column === 'user_id') {
              matched = matched.filter((row) => row.user_id === value)
            }
            return builder
          },
          maybeSingle: async () =>
            state.sharingError
              ? { data: null, error: state.sharingError }
              : { data: matched[0] ?? null, error: null }
        }
        return builder
      }

      let matched = [...state.users]
      const builder = {
        select: () => builder,
        ilike: (column: string, value: string) => {
          ilikeCalls.push({ column, value })
          expect(table).toBe('users')
          const literal = value.toLowerCase().replace(/\\([%_\\])/g, '$1')
          matched = matched.filter((row) => {
            const handle = String(row.twitter_username || '').toLowerCase()
            return handle === literal
          })
          return builder
        },
        limit: () => builder,
        maybeSingle: async () => ({ data: matched[0] ?? null, error: null })
      }
      return builder
    }
  }
}

function callRoute(year: string, username: string, ip = '203.0.113.1') {
  return GET(
    new NextRequest(`https://cribble.dev/api/wrapped/${year}/${username}`, {
      headers: { 'x-forwarded-for': ip }
    }),
    {
      params: Promise.resolve({ year, username })
    }
  )
}

beforeEach(() => {
  ilikeCalls.length = 0
  state.users = [
    {
      id: 42,
      twitter_username: 'birdabo',
      twitter_name: 'Bird',
      twitter_profile_image: null,
      subscription_tier: 'FREE',
      status: 'active',
      metadata: {}
    }
  ]
  state.sharing = []
  state.sharingError = null
  serviceMock.mockReset()
  serviceMock.mockImplementation(() => makeSupabaseMock())
  computeWrapMock.mockReset()
  computeWrapMock.mockResolvedValue(SAMPLE_WRAP)
  checkRateLimitMock.mockReset()
  checkRateLimitMock.mockReturnValue({
    success: true,
    limit: 60,
    remaining: 59,
    resetTime: Date.now() + 60_000
  })
})

describe('GET /api/wrapped/[year]/[username]', () => {
  it('exports force-dynamic', async () => {
    const mod = await import('./route')
    expect(mod.dynamic).toBe('force-dynamic')
  })

  it('returns 429 with private, no-store when rate limited without querying DB', async () => {
    checkRateLimitMock.mockReturnValueOnce({
      success: false,
      limit: 60,
      remaining: 0,
      resetTime: Date.now() + 30_000,
      retryAfter: 30
    })

    const response = await callRoute('2026', 'birdabo', '198.51.100.9')
    expect(response.status).toBe(429)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(response.headers.get('retry-after')).toBe('30')
    expect(await response.json()).toEqual({ error: 'Too many requests' })
    expect(serviceMock).not.toHaveBeenCalled()
    expect(computeWrapMock).not.toHaveBeenCalled()
    expect(checkRateLimitMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ maxRequests: 60 }),
      '198.51.100.9:/api/wrapped/[year]/[username]'
    )
  })

  it('returns identical 404 responses for bad years, invalid formats, unknown, private, banned, and suspended', async () => {
    state.users.push(
      {
        id: 1,
        twitter_username: 'privateuser',
        status: 'active',
        metadata: { is_private: true }
      },
      {
        id: 2,
        twitter_username: 'banneduser',
        status: 'banned',
        metadata: {}
      },
      {
        id: 3,
        twitter_username: 'suspendeduser',
        status: 'suspended',
        metadata: {}
      }
    )

    const cases: Array<[string, string]> = [
      ['2025', 'birdabo'],
      ['2027', 'birdabo'],
      ['foo', 'birdabo'],
      ['2026', 'bad user!'],
      ['2026', 'a'.repeat(41)],
      ['2026', 'unknownuser'],
      ['2026', 'privateuser'],
      ['2026', 'banneduser'],
      ['2026', 'suspendeduser']
    ]

    const bodies: unknown[] = []
    for (const [year, username] of cases) {
      const response = await callRoute(year, username)
      expect(response.status).toBe(404)
      expect(response.headers.get('cache-control')).toBe('public, s-maxage=60')
      bodies.push(await response.json())
    }

    for (const body of bodies) {
      expect(body).toEqual(bodies[0])
      expect(body).toEqual({ error: 'Not found' })
    }
    expect(computeWrapMock).not.toHaveBeenCalled()
  })

  it('escapes ilike wildcards in username lookup', async () => {
    state.users.push({
      id: 8,
      twitter_username: 'under_score',
      status: null,
      metadata: null
    })
    const response = await callRoute('2026', 'under_score')
    expect(response.status).toBe(200)
    expect(ilikeCalls).toContainEqual({ column: 'twitter_username', value: 'under\\_score' })
  })

  it('returns 200 with public cache headers and looks up usernames case-insensitively', async () => {
    state.users[0].status = null
    const response = await callRoute('2026', 'BirdAbO')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(SAMPLE_WRAP)
    expect(response.headers.get('cache-control')).toBe(
      'public, s-maxage=300, stale-while-revalidate=600'
    )
    expect(computeWrapMock).toHaveBeenCalledWith(expect.anything(), 42, expect.objectContaining({ kind: 'year' }))
  })

  it('redacts tokens and recomputes persona when user has not opted into the Burn Board', async () => {
    computeWrapMock.mockResolvedValue(TOKEN_BURNER_WRAP)

    const cases: Array<typeof state.sharing> = [
      [],
      [{ user_id: 42, leaderboard_enabled: false, consent_version: 2 }],
      [{ user_id: 42, leaderboard_enabled: true, consent_version: 1 }]
    ]

    for (const sharingRows of cases) {
      state.sharing = sharingRows
      const response = await callRoute('2026', 'birdabo')
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.tokens).toBeNull()
      expect(body.persona).toBe('night-owl')
      expect(body.busiestDay).toEqual({ date: '2026-07-15', activeMs: 1_000, tokens: 0 })
      expect(body.daily).toEqual([
        { date: '2026-07-15', activeMs: 1_000, tokens: 0 },
        { date: '2026-07-16', activeMs: 0, tokens: 0 }
      ])
    }
  })

  it('fails closed and redacts tokens when Burn Board opt-in lookup errors', async () => {
    computeWrapMock.mockResolvedValue(TOKEN_BURNER_WRAP)
    state.sharingError = { message: 'db timeout' }

    const response = await callRoute('2026', 'birdabo')
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.tokens).toBeNull()
    expect(body.persona).toBe('night-owl')
  })

  it('returns tokens and token-burner persona when user opted into the Burn Board with consent v2+', async () => {
    computeWrapMock.mockResolvedValue(TOKEN_BURNER_WRAP)
    state.sharing = [{ user_id: 42, leaderboard_enabled: true, consent_version: 2 }]

    const response = await callRoute('2026', 'birdabo')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(TOKEN_BURNER_WRAP)
  })
})
