import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { recordHypeMock, demotionMock } = vi.hoisted(() => ({
  recordHypeMock: vi.fn(),
  demotionMock: vi.fn()
}))

vi.mock('./hypeEvents', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./hypeEvents')>()
  return {
    ...actual,
    recordHypeEvents: recordHypeMock
  }
})

vi.mock('./notifications', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./notifications')>()
  return {
    ...actual,
    evaluateDemotionNotifications: demotionMock
  }
})

import {
  LEADERBOARD_REFRESH_ERROR_BACKOFF_MS,
  LEADERBOARD_REFRESH_INTERVAL_MS,
  refreshLeaderboardSnapshot,
  resetLeaderboardSnapshotThrottle
} from './leaderboardSnapshot'

const rpcMock = vi.fn()
const supabase = { rpc: rpcMock } as unknown as SupabaseClient

function makeSupabaseWithFreshness(options: {
  latestUpdatedAt?: string | null
  freshnessError?: { message: string } | null
}) {
  const fromCalls: string[] = []
  const client = {
    rpc: rpcMock,
    from: (table: string) => {
      fromCalls.push(table)
      /* eslint-disable @typescript-eslint/no-explicit-any */
      const builder: any = {
        select: () => builder,
        order: () => builder,
        limit: () => builder,
        maybeSingle: async () => {
          if (options.freshnessError) {
            return { data: null, error: options.freshnessError }
          }
          return {
            data: options.latestUpdatedAt ? { updated_at: options.latestUpdatedAt } : null,
            error: null
          }
        }
      }
      /* eslint-enable @typescript-eslint/no-explicit-any */
      return builder
    }
  } as unknown as SupabaseClient
  return { client, fromCalls }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-08-26T12:34:56.789Z'))
  resetLeaderboardSnapshotThrottle()
  rpcMock.mockReset()
  recordHypeMock.mockReset()
  recordHypeMock.mockResolvedValue(undefined)
  demotionMock.mockReset()
  demotionMock.mockResolvedValue(undefined)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('refreshLeaderboardSnapshot', () => {
  it('uses one transactional RPC and emits side effects from its committed movement rows', async () => {
    const refreshedAt = '2026-08-26T12:34:56.789+00:00'
    rpcMock.mockResolvedValue({
      data: [
        {
          user_id: 8,
          rank: 1,
          score: 5000,
          prev_rank: 2,
          rank_moved_at: refreshedAt,
          first_seen_at: '2026-07-01T00:00:00.000+00:00',
          updated_at: refreshedAt,
          refreshed_at: refreshedAt
        },
        {
          user_id: 9,
          rank: 2,
          score: 4900,
          prev_rank: 1,
          rank_moved_at: refreshedAt,
          first_seen_at: '2026-07-01T00:00:00.000+00:00',
          updated_at: refreshedAt,
          refreshed_at: refreshedAt
        }
      ],
      error: null
    })

    await refreshLeaderboardSnapshot(supabase)

    expect(rpcMock).toHaveBeenCalledTimes(1)
    expect(rpcMock).toHaveBeenCalledWith('refresh_leaderboard_snapshot')
    expect(demotionMock).toHaveBeenCalledWith(
      supabase,
      [{ userId: 9, fromRank: 1, toRank: 2 }],
      new Date(refreshedAt)
    )
    expect(recordHypeMock).toHaveBeenCalledWith(
      supabase,
      [
        expect.objectContaining({
          kind: 'throne',
          user_id: 8,
          rank: 1,
          prev_rank: 2,
          victim_user_id: 9
        })
      ]
    )
  })

  it('keeps sync successful when the snapshot RPC is unavailable', async () => {
    rpcMock.mockResolvedValue({
      data: null,
      error: { message: 'function is not deployed' }
    })

    await expect(refreshLeaderboardSnapshot(supabase)).resolves.toBeUndefined()
    expect(demotionMock).not.toHaveBeenCalled()
    expect(recordHypeMock).not.toHaveBeenCalled()
  })

  it('throttles repeated calls within the cooldown window and runs again once elapsed', async () => {
    rpcMock.mockResolvedValue({ data: [], error: null })

    await refreshLeaderboardSnapshot(supabase)
    await refreshLeaderboardSnapshot(supabase)
    vi.advanceTimersByTime(LEADERBOARD_REFRESH_INTERVAL_MS - 1_000)
    await refreshLeaderboardSnapshot(supabase)

    expect(rpcMock).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(1_000)
    await refreshLeaderboardSnapshot(supabase)
    expect(rpcMock).toHaveBeenCalledTimes(2)
  })

  it('collapses concurrent callers without stampeding the RPC', async () => {
    let resolveRpc!: (value: { data: unknown[]; error: null }) => void
    rpcMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRpc = resolve
        })
    )

    const p1 = refreshLeaderboardSnapshot(supabase)
    const p2 = refreshLeaderboardSnapshot(supabase)
    const p3 = refreshLeaderboardSnapshot(supabase)

    await Promise.resolve()
    expect(rpcMock).toHaveBeenCalledTimes(1)
    resolveRpc({ data: [], error: null })
    await Promise.all([p1, p2, p3])
    expect(rpcMock).toHaveBeenCalledTimes(1)
  })

  it('skips the RPC when another instance refreshed leaderboard_ranks recently', async () => {
    const thirtySecondsAgo = new Date(Date.now() - 30_000).toISOString()
    const { client, fromCalls } = makeSupabaseWithFreshness({
      latestUpdatedAt: thirtySecondsAgo
    })
    rpcMock.mockResolvedValue({ data: [], error: null })

    await refreshLeaderboardSnapshot(client)
    expect(fromCalls).toEqual(['leaderboard_ranks'])
    expect(rpcMock).not.toHaveBeenCalled()

    // Local cooldown synced to the remote updated_at — subsequent calls skip even the table read.
    await refreshLeaderboardSnapshot(client)
    expect(fromCalls).toEqual(['leaderboard_ranks'])
    expect(rpcMock).not.toHaveBeenCalled()

    // Once the remaining window expires, the refresh runs.
    vi.advanceTimersByTime(LEADERBOARD_REFRESH_INTERVAL_MS - 30_000)
    const staleClient = makeSupabaseWithFreshness({
      latestUpdatedAt: new Date(Date.now() - LEADERBOARD_REFRESH_INTERVAL_MS - 1_000).toISOString()
    })
    await refreshLeaderboardSnapshot(staleClient.client)
    expect(rpcMock).toHaveBeenCalledTimes(1)
  })

  it('backs off briefly on freshness or RPC error instead of hammering an unhealthy DB', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { client, fromCalls } = makeSupabaseWithFreshness({
      freshnessError: { message: 'canceling statement due to statement timeout' }
    })

    await refreshLeaderboardSnapshot(client)
    expect(fromCalls).toHaveLength(1)
    expect(rpcMock).not.toHaveBeenCalled()

    // During backoff window, do not re-query DB at all.
    vi.advanceTimersByTime(LEADERBOARD_REFRESH_ERROR_BACKOFF_MS - 1_000)
    await refreshLeaderboardSnapshot(client)
    expect(fromCalls).toHaveLength(1)

    // After backoff expires, retry is allowed.
    vi.advanceTimersByTime(1_000)
    await refreshLeaderboardSnapshot(client)
    expect(fromCalls).toHaveLength(2)
    warnSpy.mockRestore()
  })
})
