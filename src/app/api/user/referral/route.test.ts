import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resetSeasonCache } from '@/lib/seasonServer'

const USER_ID = 7
const CODE_ID = 12

type Row = Record<string, unknown>

const { state, sessionMock, supabaseMock } = vi.hoisted(() => {
  const state = {
    tables: {} as Record<string, Row[]>,
    joinedError: null as { message: string } | null
  }
  // Applies the filters the route sends, so a missing season scope shows
  // up as wrong numbers rather than a wrong call list.
  const from = (table: string) => {
    let rows = [...(state.tables[table] ?? [])]
    const keep = (test: (row: Row) => boolean) => {
      rows = rows.filter(test)
      return builder
    }
    const result = () =>
      table === 'invite_redemptions' && state.joinedError
        ? { data: null, count: null, error: state.joinedError }
        : { data: rows, count: rows.length, error: null }
    const builder = {
      select: () => builder,
      order: () => builder,
      limit: () => builder,
      eq: (column: string, value: unknown) => keep((row) => row[column] === value),
      is: (column: string, value: unknown) => keep((row) => row[column] === value),
      not: (column: string, _op: string, value: unknown) => keep((row) => row[column] !== value),
      gte: (column: string, value: string) =>
        keep((row) => Date.parse(String(row[column])) >= Date.parse(value)),
      lt: (column: string, value: string) =>
        keep((row) => Date.parse(String(row[column])) < Date.parse(value)),
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      then: (resolve: (value: ReturnType<typeof result>) => unknown) =>
        Promise.resolve(result()).then(resolve)
    }
    return builder
  }
  return { state, sessionMock: vi.fn(), supabaseMock: { from } }
})

vi.mock('@/lib/supabaseServer', () => ({ createServiceClient: () => supabaseMock }))
vi.mock('@/lib/sessionAuth', () => ({ getSessionUserId: sessionMock }))

import { GET } from './route'

const season = (number: number, status: string, starts_at: string, ends_at: string) => ({
  id: number * 10,
  number,
  name: `SEASON 0${number}`,
  starts_at,
  ends_at,
  status
})
const S1 = (status: string) => season(1, status, '2026-04-01T00:00:00Z', '2026-10-01T00:00:00Z')
const S2 = (status: string) => season(2, status, '2026-10-04T00:00:00Z', '2027-01-01T00:00:00Z')

const rewards = (count: number, season_id: number | null, points: number) =>
  Array.from({ length: count }, () => ({ referrer_user_id: USER_ID, season_id, points }))

const redemption = (redeemed_at: string, user_id: number | null = 99) => ({
  id: 1,
  invite_code_id: CODE_ID,
  user_id,
  redeemed_at
})

async function getReferral() {
  const response = await GET(new NextRequest('https://cribble.dev/api/user/referral'))
  return { status: response.status, body: await response.json() }
}

beforeEach(() => {
  resetSeasonCache()
  sessionMock.mockResolvedValue({ ok: true, userId: USER_ID })
  state.joinedError = null
  state.tables = {
    invite_codes: [
      { id: CODE_ID, code: 'CRIB-AAAA-BBBB', use_count: 40, created_by: USER_ID, kind: 'referral' }
    ],
    seasons: [S2('upcoming'), S1('active')],
    referral_rewards: [
      ...rewards(25, 10, 1_600),
      ...rewards(1, 10, 0),
      { referrer_user_id: 8, season_id: 10, points: 1_600 }
    ],
    invite_redemptions: [
      redemption('2026-03-31T23:59:59Z'),
      redemption('2026-04-01T00:00:00Z'),
      redemption('2026-09-30T23:59:59Z'),
      redemption('2026-09-30T23:59:59Z', null),
      redemption('2026-10-01T00:00:00Z')
    ]
  }
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('GET /api/user/referral', () => {
  it('counts the current season only, up to 40,000 PTS', async () => {
    const { status, body } = await getReferral()

    expect(status).toBe(200)
    expect(body).toMatchObject({
      code: 'CRIB-AAAA-BBBB',
      stats: { joined: 2, rewarded: 25, pointsEarned: 40_000, capRemaining: 0 },
      pointsPerRecruit: 1_600,
      cap: 25,
      season: { number: 1, name: 'SEASON 01', phase: 'active' }
    })
  })

  it('resets all four numbers when the next season starts', async () => {
    state.tables.seasons = [S2('active'), S1('complete')]

    const { body } = await getReferral()

    expect(body.stats).toEqual({ joined: 0, rewarded: 0, pointsEarned: 0, capRemaining: 25 })
    expect(body.season).toEqual({ number: 2, name: 'SEASON 02', phase: 'active' })
  })

  it('holds the closed season through intermission', async () => {
    state.tables.seasons = [S2('upcoming'), S1('complete')]

    const { body } = await getReferral()

    expect(body.stats.rewarded).toBe(25)
    expect(body.season).toEqual({ number: 1, name: 'SEASON 01', phase: 'intermission' })
  })

  it('answers with season null and unassigned rewards when there is no calendar', async () => {
    state.tables.seasons = []
    state.tables.referral_rewards = rewards(2, null, 1_600)

    const { body } = await getReferral()

    expect(body.season).toBeNull()
    expect(body.stats).toEqual({
      joined: 4,
      rewarded: 2,
      pointsEarned: 3_200,
      capRemaining: 23
    })
  })

  it('never shows the lifetime use_count as a season count', async () => {
    state.joinedError = { message: 'timeout' }

    expect((await getReferral()).body.stats.joined).toBe(26)
  })

  it('passes a failed session through', async () => {
    sessionMock.mockResolvedValue({ ok: false, status: 401, error: 'Not authenticated' })

    expect((await getReferral()).status).toBe(401)
  })
})
