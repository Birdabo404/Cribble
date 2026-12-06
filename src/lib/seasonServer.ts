// Server-side season lookups. All reads go through the service-role
// client (the seasons table is RLS-locked with no policies). Every helper
// degrades to a "no calendar" answer when the seasons table is missing
// (migration 025 not applied yet) so routes keep serving instead of 500ing.
//
// Seasons change at most once per quarter (via 15-minute pg_cron season_tick),
// so successful reads are cached in-process for SEASON_CACHE_TTL_MS with
// single-flight coalescing to avoid hitting Postgres on every hot-path sync
// and leaderboard request. Failed reads are never cached.

import type { SupabaseClient } from '@supabase/supabase-js'
import { deriveSeasonState, type SeasonRow, type SeasonState } from './season'

export const SEASON_COLUMNS = 'id, number, name, starts_at, ends_at, status'

export const SEASON_CACHE_TTL_MS = 30 * 1000

let seasonStateCache: { value: SeasonState; expiresAtMs: number } | null = null
let seasonStateInflight: Promise<SeasonState> | null = null

let activeWindowCache: { value: ActiveSeasonWindowLookup; expiresAtMs: number } | null = null
let activeWindowInflight: Promise<ActiveSeasonWindowLookup> | null = null

/** Clear cached season lookups (intended for tests or admin mutations). */
export function resetSeasonCache(): void {
  seasonStateCache = null
  seasonStateInflight = null
  activeWindowCache = null
  activeWindowInflight = null
}

export async function fetchSeasonState(supabase: SupabaseClient): Promise<SeasonState> {
  const nowMs = Date.now()
  if (seasonStateCache && nowMs < seasonStateCache.expiresAtMs) {
    return seasonStateCache.value
  }
  if (seasonStateInflight) return seasonStateInflight

  const run = (async (): Promise<SeasonState> => {
    try {
      // The calendar stays tiny (4 rows/year); the cap just bounds the read.
      const { data, error } = await supabase
        .from('seasons')
        .select(SEASON_COLUMNS)
        .order('number', { ascending: false })
        .limit(12)

      if (error) {
        console.warn('[Season] Calendar read failed:', error.message)
        return deriveSeasonState([])
      }
      const state = deriveSeasonState((data || []) as SeasonRow[])
      seasonStateCache = { value: state, expiresAtMs: Date.now() + SEASON_CACHE_TTL_MS }
      return state
    } catch (err) {
      console.warn('[Season] Calendar unavailable:', err)
      return deriveSeasonState([])
    }
  })()

  seasonStateInflight = run
  try {
    return await run
  } finally {
    if (seasonStateInflight === run) seasonStateInflight = null
  }
}

export interface SeasonWindowMs {
  startMs: number
  endMs: number
}

export interface ActiveSeasonWindowLookup {
  /** False when the seasons table itself is unreachable — callers must
   *  then leave season_score alone (the column may not exist either). */
  available: boolean
  /** The active season's window, or null during intermission. */
  window: SeasonWindowMs | null
}

export async function fetchActiveSeasonWindow(
  supabase: SupabaseClient
): Promise<ActiveSeasonWindowLookup> {
  const nowMs = Date.now()
  if (activeWindowCache && nowMs < activeWindowCache.expiresAtMs) {
    return activeWindowCache.value
  }
  if (activeWindowInflight) return activeWindowInflight

  const run = (async (): Promise<ActiveSeasonWindowLookup> => {
    try {
      const { data, error } = await supabase
        .from('seasons')
        .select('starts_at, ends_at')
        .eq('status', 'active')
        .order('number', { ascending: true })
        .limit(1)
        .maybeSingle()

      if (error) {
        console.warn('[Season] Active window read failed:', error.message)
        return { available: false, window: null }
      }
      if (!data) {
        const result: ActiveSeasonWindowLookup = { available: true, window: null }
        activeWindowCache = { value: result, expiresAtMs: Date.now() + SEASON_CACHE_TTL_MS }
        return result
      }

      const startMs = Date.parse(String(data.starts_at))
      const endMs = Date.parse(String(data.ends_at))
      const result: ActiveSeasonWindowLookup =
        Number.isFinite(startMs) && Number.isFinite(endMs)
          ? { available: true, window: { startMs, endMs } }
          : { available: true, window: null }

      activeWindowCache = { value: result, expiresAtMs: Date.now() + SEASON_CACHE_TTL_MS }
      return result
    } catch (err) {
      console.warn('[Season] Active window unavailable:', err)
      return { available: false, window: null }
    }
  })()

  activeWindowInflight = run
  try {
    return await run
  } finally {
    if (activeWindowInflight === run) activeWindowInflight = null
  }
}
