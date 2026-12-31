import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { serviceMock, computeWrapMock, state } = vi.hoisted(() => {
  const state = {
    users: [] as Array<Record<string, unknown>>
  }
  return {
    state,
    serviceMock: vi.fn(),
    computeWrapMock: vi.fn()
  }
})

vi.mock('@/lib/supabaseServer', () => ({ createServiceClient: serviceMock }))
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

const ilikeCalls: Array<{ column: string; value: string }> = []

function makeSupabaseMock() {
  return {
    from: (table: string) => {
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

function callRoute(year: string, username: string) {
  return GET(new NextRequest(`https://cribble.dev/api/wrapped/${year}/${username}`), {
    params: Promise.resolve({ year, username })
  })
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
  serviceMock.mockReset()
  serviceMock.mockImplementation(() => makeSupabaseMock())
  computeWrapMock.mockReset()
  computeWrapMock.mockResolvedValue(SAMPLE_WRAP)
})

describe('GET /api/wrapped/[year]/[username]', () => {
  it('exports force-dynamic', async () => {
    const mod = await import('./route')
    expect(mod.dynamic).toBe('force-dynamic')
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
})
