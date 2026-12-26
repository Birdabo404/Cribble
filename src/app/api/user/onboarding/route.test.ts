import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BOARD_LIMIT } from '@/lib/leaderboardEngine'

const USER_ID = 42

interface ScoreFixture {
  total_score: number | null
  bonus_score: number | null
}

const { state, rpcMock, sessionMock, supabaseMock } = vi.hoisted(() => {
  const state = {
    user: null as Record<string, unknown> | null,
    score: null as ScoreFixture | null,
    scoreError: null as { message: string } | null,
    board: [] as { user_id: number; rank: number }[],
    boardError: null as { message: string } | null,
    saved: null as { metadata: Record<string, unknown> } | null
  }
  const rpcMock = vi.fn(() => ({
    select: async () =>
      state.boardError
        ? { data: null, error: state.boardError }
        : { data: state.board, error: null }
  }))
  const from = (table: string) => {
    const builder = {
      select: () => builder,
      eq: () => builder,
      update: (values: { metadata: Record<string, unknown> }) => {
        state.saved = values
        return builder
      },
      single: async () =>
        state.user && table === 'users'
          ? { data: state.user, error: null }
          : { data: null, error: { code: 'PGRST116' } },
      maybeSingle: async () =>
        state.scoreError
          ? { data: null, error: state.scoreError }
          : { data: table === 'user_scores' ? state.score : null, error: null }
    }
    return builder
  }
  return { state, rpcMock, sessionMock: vi.fn(), supabaseMock: { from, rpc: rpcMock } }
})

vi.mock('@/lib/supabaseServer', () => ({ createServiceClient: () => supabaseMock }))
vi.mock('@/lib/sessionAuth', () => ({ getSessionUserId: sessionMock }))
vi.mock('@/lib/entitlementGrant', () => ({ grantBetaTesterPlate: vi.fn() }))

import { GET, POST } from './route'

async function getStatus(query = '') {
  const response = await GET(
    new NextRequest(`https://cribble.dev/api/user/onboarding${query}`)
  )
  return { status: response.status, body: await response.json() }
}

/** A board of `size` seeded players, with the test user at `rank`. */
function boardWithUserAt(rank: number, size: number) {
  return Array.from({ length: size }, (_, i) => ({
    user_id: i + 1 === rank ? USER_ID : 10_000 + i,
    rank: i + 1
  }))
}

beforeEach(() => {
  state.user = {
    id: USER_ID,
    twitter_username: 'pilot',
    user_type: 'developer',
    onboarded_at: '2026-12-26T10:00:00Z',
    metadata: {},
    created_at: '2026-12-26T09:59:00Z',
    last_extension_sync: null,
    active_device_uuid: null
  }
  state.score = null
  state.scoreError = null
  state.board = []
  state.boardError = null
  state.saved = null
  rpcMock.mockClear()
  sessionMock.mockResolvedValue({ ok: true, userId: USER_ID })
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

describe('GET /api/user/onboarding — first signal', () => {
  it('does not count an empty device heartbeat as a first signal', async () => {
    // What /api/extension/sync leaves behind after a bare registration.
    state.user = {
      ...state.user,
      last_extension_sync: '2026-12-26T10:01:00Z',
      active_device_uuid: '5b0d4a52-7f6e-4c2a-9a1c-3f9e8d7c6b5a'
    }

    const { body } = await getStatus('?standing=1')

    expect(body.extensionLinked).toBe(true)
    expect(body.firstSignal).toEqual({ verified: false, points: 0, standing: null })
    expect(rpcMock).not.toHaveBeenCalled()
  })

  it('does not count a zero-score row', async () => {
    state.score = { total_score: 0, bonus_score: 0 }
    const { body } = await getStatus()
    expect(body.firstSignal).toEqual({ verified: false, points: 0, standing: null })
  })

  it('does not count referral points, which rank nobody', async () => {
    state.score = { total_score: 500, bonus_score: 500 }
    const { body } = await getStatus()
    expect(body.firstSignal.verified).toBe(false)
  })

  it('returns tracked points, live rank and player count once activity is stored', async () => {
    state.score = { total_score: 540, bonus_score: 500 }
    state.board = boardWithUserAt(149, 150)

    const { body } = await getStatus('?standing=1')

    expect(body.firstSignal).toEqual({
      verified: true,
      points: 40,
      standing: { rank: 149, totalPlayers: 150 }
    })
    expect(rpcMock).toHaveBeenCalledWith('leaderboard_standings', {
      p_board: 'season',
      p_limit: BOARD_LIMIT
    })
  })

  it('leaves the board unread unless the caller asks for the standing', async () => {
    state.score = { total_score: 40, bonus_score: 0 }
    const { body } = await getStatus()
    expect(body.firstSignal).toEqual({ verified: true, points: 40, standing: null })
    expect(rpcMock).not.toHaveBeenCalled()
  })

  it('gives no rank to a tracked user missing from the season board', async () => {
    state.score = { total_score: 40, bonus_score: 0 }
    state.board = boardWithUserAt(0, 3)
    const { body } = await getStatus('?standing=1')
    expect(body.firstSignal.standing).toEqual({ rank: null, totalPlayers: 3 })
  })

  it('does not pass the row cap off as the player count', async () => {
    state.score = { total_score: 40, bonus_score: 0 }
    state.board = boardWithUserAt(12, BOARD_LIMIT)
    const { body } = await getStatus('?standing=1')
    expect(body.firstSignal.standing).toEqual({ rank: 12, totalPlayers: null })
  })

  it('keeps the verified points when only the board read fails', async () => {
    state.score = { total_score: 40, bonus_score: 0 }
    state.boardError = { message: 'statement timeout' }
    const { body } = await getStatus('?standing=1')
    expect(body.firstSignal).toEqual({ verified: true, points: 40, standing: null })
  })

  it('reports a failed score read as unknown and still answers', async () => {
    state.scoreError = { message: 'connection reset' }
    const { status, body } = await getStatus('?standing=1')
    expect(status).toBe(200)
    expect(body.onboarded).toBe(true)
    expect(body.firstSignal).toEqual({ verified: null, points: 0, standing: null })
  })
})

describe('POST /api/user/onboarding — tools', () => {
  it('saves the picks the page offers and nothing else', async () => {
    const response = await POST(
      new NextRequest('https://cribble.dev/api/user/onboarding', {
        method: 'POST',
        body: JSON.stringify({ topTools: ['t3-code', 'hermes', 'not-a-tool', 't3-code'] })
      })
    )
    expect(response.status).toBe(200)
    expect(state.saved?.metadata.top_tools).toEqual(['t3-code', 'hermes'])
  })
})

describe('GET /api/user/onboarding — access', () => {
  it('rejects a missing session', async () => {
    sessionMock.mockResolvedValue({ ok: false, status: 401, error: 'Unauthorized' })
    expect((await getStatus()).status).toBe(401)
  })

  it('returns 404 when the user row is gone', async () => {
    state.user = null
    expect((await getStatus()).status).toBe(404)
  })
})
