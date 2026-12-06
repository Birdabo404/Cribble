// Rank-snapshot maintenance for the Burn Board, the burn twin of
// leaderboardSnapshot.ts.
//
// The agent usage sync route calls refreshBurnBoardSnapshot after an
// opted-in ingest that changed stored usage (and the sharing toggle
// forces a refresh after an opt-in/out so the board's composition
// reshuffles immediately). The database RPC (migration 065) performs
// the canonical burn ranking, diff, stale-row cleanup and writes in one
// advisory-locked transaction; this wrapper throttles sync-triggered
// refreshes across instances and records the billboard events the
// committed movement rows describe.

import type { SupabaseClient } from '@supabase/supabase-js'
import { deriveBurnHypeEvents, recordHypeEvents, type BurnHypeDiffRow } from './hypeEvents'
import { fetchSeasonState } from './seasonServer'
import { exactDecimal, resolveTokenBoardWindow } from './tokenLeaderboard'

export const BURN_BOARD_REFRESH_INTERVAL_MS = 3 * 60 * 1000
export const BURN_BOARD_REFRESH_ERROR_BACKOFF_MS = 30 * 1000

interface BurnSnapshotRefreshRow {
  user_id: number | string
  rank: number | string
  burn_usd: number | string | null
  prev_rank: number | string | null
  rank_moved_at: string | null
  first_seen_at: string
  updated_at: string
  refreshed_at: string
}

export interface RefreshBurnBoardSnapshotOptions {
  /** Bypass cooldown and cross-instance freshness checks (e.g. opt-in/out toggle). */
  force?: boolean
}

let nextEligibleAtMs = 0
let inFlightRefresh: Promise<void> | null = null

/** Reset module-level throttle state (intended for tests). */
export function resetBurnBoardSnapshotThrottle(): void {
  nextEligibleAtMs = 0
  inFlightRefresh = null
}

async function checkCrossInstanceFreshness(
  supabase: SupabaseClient,
  nowMs: number
): Promise<'fresh' | 'stale' | 'error'> {
  if (typeof supabase.from !== 'function') return 'stale'

  const { data, error } = await supabase
    .from('burn_board_ranks')
    .select('updated_at')
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) {
    console.warn('[BurnBoard] Snapshot freshness check failed:', error.message)
    return 'error'
  }

  if (!data?.updated_at) return 'stale'

  const lastUpdatedMs = Date.parse(String(data.updated_at))
  if (Number.isFinite(lastUpdatedMs) && nowMs - lastUpdatedMs < BURN_BOARD_REFRESH_INTERVAL_MS) {
    nextEligibleAtMs = Math.max(nextEligibleAtMs, lastUpdatedMs + BURN_BOARD_REFRESH_INTERVAL_MS)
    return 'fresh'
  }

  return 'stale'
}

/**
 * Ask Postgres to recompute and persist the Burn Board rank diff, throttled
 * to at most once every BURN_BOARD_REFRESH_INTERVAL_MS unless `force` is set.
 */
export async function refreshBurnBoardSnapshot(
  supabase: SupabaseClient,
  options?: RefreshBurnBoardSnapshotOptions
): Promise<void> {
  const force = options?.force === true
  const nowMs = Date.now()

  if (!force) {
    if (inFlightRefresh) return
    if (nowMs < nextEligibleAtMs) return
  }

  const run = (async () => {
    try {
      if (!force) {
        const freshness = await checkCrossInstanceFreshness(supabase, nowMs)
        switch (freshness) {
          case 'fresh':
            return
          case 'error':
            nextEligibleAtMs = Date.now() + BURN_BOARD_REFRESH_ERROR_BACKOFF_MS
            return
          case 'stale':
            break
          default: {
            const exhaustive: never = freshness
            throw new Error(`Unhandled freshness state: ${String(exhaustive)}`)
          }
        }
      }

      const season = await fetchSeasonState(supabase)
      const window = resolveTokenBoardWindow('season', season, Date.now(), 'UTC')
      const { data, error } = await supabase.rpc('refresh_burn_board_snapshot', {
        p_since: window.since,
        p_until: window.until,
        p_since_at: season.current?.startsAt ?? null,
        p_until_at: season.current?.endsAt ?? null
      })
      if (error) {
        console.warn('[BurnBoard] Transactional snapshot refresh failed:', error.message)
        nextEligibleAtMs = Date.now() + BURN_BOARD_REFRESH_ERROR_BACKOFF_MS
        return
      }

      nextEligibleAtMs = Date.now() + BURN_BOARD_REFRESH_INTERVAL_MS

      const rows = (data || []) as unknown as BurnSnapshotRefreshRow[]
      if (rows.length === 0) return

      const refreshedAtMs = Date.parse(rows[0].refreshed_at)
      if (!Number.isFinite(refreshedAtMs)) {
        console.warn('[BurnBoard] Snapshot refresh returned an invalid timestamp')
        return
      }
      const now = new Date(refreshedAtMs)
      const updates: BurnHypeDiffRow[] = rows.map((row) => ({
        user_id: Number(row.user_id),
        rank: Number(row.rank),
        prev_rank: row.prev_rank === null ? null : Number(row.prev_rank),
        rank_moved_at: row.rank_moved_at
          ? new Date(row.rank_moved_at).toISOString()
          : null,
        burn_usd: exactDecimal(row.burn_usd)
      }))

      await recordHypeEvents(supabase, deriveBurnHypeEvents(updates, now))
    } catch (err) {
      console.warn('[BurnBoard] Snapshot refresh unavailable:', err)
      nextEligibleAtMs = Date.now() + BURN_BOARD_REFRESH_ERROR_BACKOFF_MS
    }
  })()

  if (!force) {
    inFlightRefresh = run
  }
  try {
    await run
  } finally {
    if (inFlightRefresh === run) {
      inFlightRefresh = null
    }
  }
}
