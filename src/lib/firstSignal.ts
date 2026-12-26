// First-signal verification: has this account ever earned tracked score, and
// if so, what is it worth right now?
//
// `users.last_extension_sync` can't answer that. The sync route stamps it on
// every accepted call, including the empty device registration /welcome sends
// before the user has opened a single AI tool, so it means "device seen" and
// nothing more. The rule here is the one the leaderboards rank by (migration
// 076): total_score minus bonus_score above zero, which excludes empty
// heartbeats and referral bonuses alike. An account this calls verified is an
// account the board will list.

import type { SupabaseClient } from '@supabase/supabase-js'
import { BOARD_LIMIT } from './leaderboardEngine'

export interface FirstSignalStanding {
  /** Place on the season board, the one /leaderboard opens on. Null when the
   *  user isn't among the rows the board publishes. */
  rank: number | null
  /** Ranked players on that board. Null past the board's row cap, where the
   *  count is unknown. */
  totalPlayers: number | null
}

export interface FirstSignalStatus {
  /** Null means the read failed: unknown, never "no". */
  verified: boolean | null
  /** Tracked points, referral bonuses excluded. */
  points: number
  /** Only read when asked for and verified. */
  standing: FirstSignalStanding | null
}

const UNKNOWN: FirstSignalStatus = { verified: null, points: 0, standing: null }

export interface ScoreRow {
  total_score: number | string | null
  bonus_score: number | string | null
}

/** Tracked points on a user_scores row. No row, or a row a recalculation
 *  left at zero, is zero. */
export function trackedPoints(row: ScoreRow | null): number {
  if (row === null) return 0
  const points = Number(row.total_score ?? 0) - Number(row.bonus_score ?? 0)
  return Number.isFinite(points) ? Math.max(0, points) : 0
}

/** Rank and player count from one read of the board, so the two always agree
 *  with each other and with what /leaderboard shows. */
async function readStanding(
  supabase: SupabaseClient,
  userId: number
): Promise<FirstSignalStanding | null> {
  const { data, error } = await supabase
    .rpc('leaderboard_standings', { p_board: 'season', p_limit: BOARD_LIMIT })
    .select('user_id, rank')

  if (error || !Array.isArray(data)) {
    console.warn('[firstSignal] standings read failed:', error?.message)
    return null
  }

  const rows = data as { user_id: number | string; rank: number | string }[]
  const own = rows.find((row) => Number(row.user_id) === userId)
  return {
    rank: own ? Number(own.rank) : null,
    totalPlayers: rows.length < BOARD_LIMIT ? rows.length : null
  }
}

export async function readFirstSignal(
  supabase: SupabaseClient,
  userId: number,
  options: { withStanding?: boolean } = {}
): Promise<FirstSignalStatus> {
  const { data, error } = await supabase
    .from('user_scores')
    .select('total_score, bonus_score')
    .eq('user_id', userId)
    .maybeSingle()

  if (error) {
    console.warn('[firstSignal] score read failed:', error.message)
    return UNKNOWN
  }

  const points = trackedPoints(data as ScoreRow | null)
  if (points === 0) return { verified: false, points: 0, standing: null }

  return {
    verified: true,
    points,
    standing: options.withStanding ? await readStanding(supabase, userId) : null
  }
}
