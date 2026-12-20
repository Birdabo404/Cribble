import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { rpcMock, movementMock, devicesMock, playingNowCountMock } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  movementMock: vi.fn(),
  devicesMock: vi.fn(),
  playingNowCountMock: vi.fn()
}))

vi.mock('next/cache', () => ({
  unstable_cache:
    (loader: (...args: unknown[]) => unknown) =>
    (...args: unknown[]) =>
      loader(...args)
}))

vi.mock('@/lib/supabaseServer', () => ({
  createServiceClient: () => ({
    rpc: rpcMock,
    from: (table: string) => {
      if (table === 'users') {
        return {
          select: () => ({
            or: () => ({
              gt: (...args: unknown[]) => playingNowCountMock(...args)
            })
          })
        }
      }
      return {
        select: () => ({
          in: () => ({
            not: () => ({
              limit: () => devicesMock()
            })
          })
        })
      }
    }
  })
}))

vi.mock('@/lib/seasonServer', () => ({
  fetchSeasonState: vi.fn(async () => ({
    phase: 'active',
    current: {
      id: 1,
      number: 1,
      name: 'SEASON 01',
      startsAt: '2026-08-01T00:00:00.000Z',
      endsAt: '2026-09-01T00:00:00.000Z',
      status: 'active'
    },
    next: null
  }))
}))

vi.mock('@/lib/leaderboardSnapshot', () => ({
  readRankMovements: movementMock
}))

vi.mock('@/lib/entitlements', () => ({
  getOwnedPlateIdsBatch: vi.fn(async () => new Map()),
  isProTier: vi.fn(() => false),
  resolveEquippedPlate: vi.fn(() => null)
}))

vi.mock('@/lib/teams', () => ({
  getAffiliatedTeamsBatch: vi.fn(async () => new Map())
}))

vi.mock('@/lib/publicProfile', () => ({
  isMissingFollowsTable: vi.fn(() => false),
  readAccountIsPrivate: vi.fn(() => false)
}))

vi.mock('@/lib/sessionAuth', () => ({
  getSessionUserId: vi.fn(async () => ({
    ok: false,
    status: 401,
    error: 'Unauthorized'
  }))
}))

vi.mock('@/lib/userStats', () => ({
  parseStoredTopTools: vi.fn(() => [])
}))

import { BOARD_LIMIT } from '@/lib/leaderboardEngine'
import { resetPlayingNowCache } from '@/lib/playingNow'
import { GET } from './route'

function scoreRow(userId: number, score: number) {
  return {
    user_id: userId,
    rank: 0,
    score,
    total_score: score,
    today_score: score,
    week_score: score,
    season_score: score,
    last_calculated_at: '2026-08-26T12:00:00.000Z',
    top_tools: [],
    twitter_username: `pilot${userId}`,
    twitter_name: `Pilot ${userId}`,
    twitter_profile_image: null,
    created_at: '2026-01-01T00:00:00.000Z',
    last_extension_sync: null,
    subscription_tier: 'FREE',
    user_type: null,
    metadata: {},
    device_last_sync_at: null
  }
}

beforeEach(() => {
  resetPlayingNowCache()
  rpcMock.mockReset()
  movementMock.mockReset()
  movementMock.mockResolvedValue(new Map())
  devicesMock.mockReset()
  devicesMock.mockResolvedValue({ data: [], error: null })
  playingNowCountMock.mockReset()
  playingNowCountMock.mockResolvedValue({ count: 7, error: null })
})

describe('GET /api/leaderboard', () => {
  it('serves every ranked player when the population exceeds 100 users', async () => {
    // The real leader is deliberately the 101st source row. The historical
    // users-first query limited this source to 100 parents before ordering
    // the embedded scores, which dropped this player entirely — and until
    // migration 060 the board itself truncated at 100, hiding everyone
    // ranked below.
    const source = Array.from({ length: 101 }, (_, index) => {
      const userId = index + 1
      return scoreRow(userId, userId === 101 ? 1_000_000 : 10_000 - userId)
    })

    rpcMock.mockImplementation(
      async (name: string, args: { p_board: string; p_limit: number }) => {
        if (name !== 'leaderboard_standings') {
          return { data: null, error: { message: `Unexpected RPC: ${name}` } }
        }
        const data = [...source]
          .sort((a, b) => b.score - a.score || a.user_id - b.user_id)
          .slice(0, args.p_limit)
          .map((row, index) => ({ ...row, rank: index + 1 }))
        return { data, error: null }
      }
    )

    const response = await GET(
      new NextRequest('https://cribble.dev/api/leaderboard?board=season')
    )
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(rpcMock).toHaveBeenCalledWith('leaderboard_standings', {
      p_board: 'season',
      p_limit: BOARD_LIMIT
    })
    expect(body.data).toHaveLength(101)
    expect(body.data[0]).toMatchObject({
      userId: 101,
      username: 'pilot101',
      score: 1_000_000,
      rank: 1
    })
    // The weakest player is no longer pushed off the board by the 101st.
    expect(body.data.at(-1)).toMatchObject({ userId: 100, rank: 101 })
  })

  it('publishes the latest device country unless the player turned the board off', async () => {
    const rows = [
      { ...scoreRow(1, 400), rank: 1, metadata: {} },
      { ...scoreRow(2, 300), rank: 2, metadata: { leaderboardCountry: 'US' } },
      { ...scoreRow(3, 200), rank: 3, metadata: { leaderboardCountryOff: true } },
      { ...scoreRow(4, 100), rank: 4, metadata: { leaderboardCountry: null } }
    ]
    rpcMock.mockResolvedValue({ data: rows, error: null })
    devicesMock.mockResolvedValue({
      data: [
        { user_id: 1, country_code: 'us', last_sync_at: '2026-08-01T00:00:00.000Z' },
        { user_id: 1, country_code: 'PH', last_sync_at: '2026-09-01T00:00:00.000Z' },
        { user_id: 2, country_code: 'DE', last_sync_at: '2026-09-01T00:00:00.000Z' },
        { user_id: 3, country_code: 'JP', last_sync_at: '2026-09-01T00:00:00.000Z' },
        { user_id: 4, country_code: 'JP', last_sync_at: '2026-09-01T00:00:00.000Z' }
      ],
      error: null
    })

    const response = await GET(
      new NextRequest('https://cribble.dev/api/leaderboard?board=season')
    )
    const body = await response.json()

    expect(body.data.map((row: { country: string | null }) => row.country)).toEqual([
      'PH',
      'DE',
      null,
      null
    ])
  })

  it('returns playingNow and caches it across repeated polls', async () => {
    rpcMock.mockResolvedValue({ data: [{ ...scoreRow(1, 500), rank: 1 }], error: null })
    playingNowCountMock.mockResolvedValue({ count: 11, error: null })

    const first = await GET(
      new NextRequest('https://cribble.dev/api/leaderboard?board=season')
    )
    const firstBody = await first.json()
    expect(first.status).toBe(200)
    expect(firstBody.playingNow).toBe(11)
    expect(playingNowCountMock).toHaveBeenCalledTimes(1)

    const second = await GET(
      new NextRequest('https://cribble.dev/api/leaderboard?board=season')
    )
    const secondBody = await second.json()
    expect(second.status).toBe(200)
    expect(secondBody.playingNow).toBe(11)
    expect(playingNowCountMock).toHaveBeenCalledTimes(1)
  })

  it('omits playingNow and still returns 200 when the count query fails cold', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    rpcMock.mockResolvedValue({ data: [{ ...scoreRow(1, 500), rank: 1 }], error: null })
    playingNowCountMock.mockResolvedValue({ count: null, error: { message: 'timeout' } })

    const response = await GET(
      new NextRequest('https://cribble.dev/api/leaderboard?board=season')
    )
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.success).toBe(true)
    expect('playingNow' in body).toBe(false)
    warnSpy.mockRestore()
  })
})
