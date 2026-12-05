import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ScoreEventWithTimestamp } from './scoring'

// The 036 rollup backfill contract: stored columns are served as-is once
// stats_updated_at is set, and a pre-036 or missing row replays events
// exactly once and persists.

const fetchAllUserEventsMock = vi.fn()

vi.mock('./scoring', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./scoring')>()
  return {
    ...actual,
    fetchAllUserEvents: (...args: unknown[]) => fetchAllUserEventsMock(...args)
  }
})

import { ensureUserStatsRollup, type UserStatsRollupColumns } from './userStats'

const heartbeat = (timestamp: string, activeMs: number): ScoreEventWithTimestamp => ({
  timestamp,
  active_ms: activeMs,
  total_ms: activeMs,
  visits: 0,
  domain: 'cursor.com'
})

describe('ensureUserStatsRollup backfill gate', () => {
  const upserts: Array<Record<string, unknown>> = []

  const client = {
    from: (table: string) => {
      expect(table).toBe('user_scores')
      return {
        upsert: async (row: Record<string, unknown>) => {
          upserts.push(row)
          return { error: null }
        }
      }
    }
  } as unknown as SupabaseClient

  const backfilled: UserStatsRollupColumns = {
    top_tools: [],
    active_days: 3,
    longest_streak: 2,
    total_active_ms: 9_000,
    stats_updated_at: '2026-09-01T00:00:00.000Z'
  }

  beforeEach(() => {
    upserts.length = 0
    fetchAllUserEventsMock.mockReset()
    fetchAllUserEventsMock.mockResolvedValue({
      events: [heartbeat('2026-09-02T10:00:00.000Z', 4_000)],
      column: 'user_id'
    })
  })

  it('returns stored columns untouched once stats_updated_at is set', async () => {
    const rollup = await ensureUserStatsRollup(client, 7, backfilled)
    expect(fetchAllUserEventsMock).not.toHaveBeenCalled()
    expect(upserts).toEqual([])
    expect(rollup).toEqual({
      topTools: [],
      activeDays: 3,
      longestStreak: 2,
      totalActiveMs: 9_000
    })
  })

  it('replays events once and persists a pre-036 row', async () => {
    const rollup = await ensureUserStatsRollup(client, 7, { stats_updated_at: null })
    expect(fetchAllUserEventsMock).toHaveBeenCalledTimes(1)
    expect(rollup).toMatchObject({ activeDays: 1, totalActiveMs: 4_000 })
    expect(upserts).toHaveLength(1)
    expect(upserts[0]).toMatchObject({ user_id: 7, active_days: 1, total_active_ms: 4_000 })
    expect(typeof upserts[0].stats_updated_at).toBe('string')
    expect(upserts[0]).not.toHaveProperty('activity_days')
  })

  it('backfills a missing row too', async () => {
    const rollup = await ensureUserStatsRollup(client, 7, null)
    expect(fetchAllUserEventsMock).toHaveBeenCalledTimes(1)
    expect(rollup?.activeDays).toBe(1)
    expect(upserts).toHaveLength(1)
  })

  it('returns null without persisting when the events read fails', async () => {
    fetchAllUserEventsMock.mockResolvedValue({ events: null, column: 'user_id' })
    const rollup = await ensureUserStatsRollup(client, 7, { stats_updated_at: null })
    expect(rollup).toBeNull()
    expect(upserts).toEqual([])
  })
})
