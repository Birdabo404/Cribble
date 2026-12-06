// Near-live "PLAYING NOW" count for the leaderboard stat bar: eligible
// leaderboard users (active/null status with a user_scores row, matching
// leaderboard_standings eligibility across all users) whose extension
// synced within the last 5 minutes.
//
// Read via one indexed head-only count query on users (no events_raw
// access) and cached for 3 minutes with single-flight coalescing plus a
// stale-on-error fallback so 15s client polls never hit Supabase for it
// and a transient failure never 500s the leaderboard.

import type { SupabaseClient } from '@supabase/supabase-js'

export const PLAYING_NOW_WINDOW_MS = 5 * 60 * 1000
export const PLAYING_NOW_CACHE_TTL_MS = 3 * 60 * 1000
export const PLAYING_NOW_CACHE_REVALIDATE_SECONDS = 180
export const PLAYING_NOW_ERROR_BACKOFF_MS = 30 * 1000

/** Eligible account statuses, matching leaderboard_standings (migration 060). */
export const ELIGIBLE_STATUS_FILTER = 'status.is.null,status.eq.active'

export function playingNowCutoffIso(nowMs: number = Date.now()): string {
  return new Date(nowMs - PLAYING_NOW_WINDOW_MS).toISOString()
}

export async function fetchPlayingNowCount(
  supabase: SupabaseClient,
  nowMs: number = Date.now()
): Promise<number> {
  const since = playingNowCutoffIso(nowMs)
  const { count, error } = await supabase
    .from('users')
    .select('id, user_scores!inner(user_id)', { count: 'exact', head: true })
    .or(ELIGIBLE_STATUS_FILTER)
    .gt('last_extension_sync', since)

  if (error || count === null || !Number.isFinite(count)) {
    throw new Error(error?.message || 'Playing-now count unavailable')
  }
  return Math.max(0, Math.trunc(count))
}

interface PlayingNowCacheEntry {
  value: number
  expiresAtMs: number
}

let cacheEntry: PlayingNowCacheEntry | null = null
let errorBackoffUntilMs = 0
let inflight: Promise<number | null> | null = null

/** Clear cached playing-now state (for isolated unit tests). */
export function resetPlayingNowCache(): void {
  cacheEntry = null
  errorBackoffUntilMs = 0
  inflight = null
}

/**
 * Return the cached playing-now count, refreshing via `loader` at most once
 * every PLAYING_NOW_CACHE_TTL_MS (3 minutes) with single-flight coalescing.
 * On failure, falls back to the last cached value (or null if cold) and
 * backs off briefly so outages do not stampede the DB.
 */
export async function getPlayingNow(
  loader: () => Promise<number>,
  nowMs: number = Date.now()
): Promise<number | null> {
  if (cacheEntry && nowMs < cacheEntry.expiresAtMs) {
    return cacheEntry.value
  }
  if (nowMs < errorBackoffUntilMs) {
    return cacheEntry ? cacheEntry.value : null
  }
  if (inflight) return inflight

  const run = (async (): Promise<number | null> => {
    try {
      const raw = await loader()
      if (!Number.isFinite(raw) || raw < 0) {
        throw new Error(`Invalid playing-now count: ${String(raw)}`)
      }
      const value = Math.trunc(raw)
      cacheEntry = {
        value,
        expiresAtMs: nowMs + PLAYING_NOW_CACHE_TTL_MS
      }
      errorBackoffUntilMs = 0
      return value
    } catch (err) {
      console.warn(
        '[Leaderboard] Playing-now count failed:',
        err instanceof Error ? err.message : err
      )
      errorBackoffUntilMs = nowMs + PLAYING_NOW_ERROR_BACKOFF_MS
      return cacheEntry ? cacheEntry.value : null
    }
  })()

  inflight = run
  try {
    return await run
  } finally {
    if (inflight === run) inflight = null
  }
}
