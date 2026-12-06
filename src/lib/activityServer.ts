import type { SupabaseClient } from '@supabase/supabase-js'
import type { ActivityDay } from './activity'
import {
  buildEventKeysetOrFilter,
  fetchAllEventPagesByCursor,
  formatEventCursorTimestamp
} from './eventsFetch'
import { getEventsIdentityColumn } from './eventsIdentity'
import { scoreFromEvents, type ScoreEventWithTimestamp } from './scoring'

const DAY_MS = 86_400_000

const toDateKeyUtc = (ms: number) => new Date(ms).toISOString().split('T')[0]

const utcDayStartMs = (date: Date) =>
  Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())

/**
 * One entry per UTC day for the `days` days ending on `now`'s UTC day,
 * oldest first. Each day's events are scored as sessions, so a cell
 * agrees with how the same activity is scored everywhere else; days
 * without events score 0 and events outside the window are ignored.
 */
export function bucketDailyScores(
  events: ScoreEventWithTimestamp[],
  days: number,
  now: Date = new Date()
): ActivityDay[] {
  const endMs = utcDayStartMs(now)
  const byDay = new Map<string, ScoreEventWithTimestamp[]>()
  for (let i = days - 1; i >= 0; i--) byDay.set(toDateKeyUtc(endMs - i * DAY_MS), [])

  for (const event of events) {
    const ts = Date.parse(String(event.timestamp))
    if (!Number.isFinite(ts)) continue
    byDay.get(toDateKeyUtc(ts))?.push(event)
  }

  return Array.from(byDay, ([date, group]) => ({ date, score: scoreFromEvents(group) }))
}

/**
 * A user's daily activity scores for the last `days` UTC days, today
 * inclusive — the read behind the dashboard's /api/user/activity and the
 * public profile's activity grid, so both surfaces light the same days.
 * Only the window is read from events_raw. Returns null when the events
 * read fails.
 */
export async function fetchDailyActivity(
  supabase: SupabaseClient,
  userId: number,
  days: number,
  now: Date = new Date()
): Promise<ActivityDay[] | null> {
  const endMs = utcDayStartMs(now)
  const column = await getEventsIdentityColumn(supabase)
  if (!column) {
    console.warn('[Activity] No compatible events_raw user column found')
    return bucketDailyScores([], days, now)
  }

  const windowStartIso = new Date(endMs - (days - 1) * DAY_MS).toISOString()
  const windowEndIso = new Date(endMs + DAY_MS).toISOString()

  const { rows, error } = await fetchAllEventPagesByCursor<ScoreEventWithTimestamp>(
    (cursor, pageSize) => {
      let query = supabase
        .from('events_raw')
        .select('id, timestamp, active_ms, total_ms, visits, domain')
        .eq(column, userId)
        .gte(
          'timestamp',
          cursor ? formatEventCursorTimestamp(cursor.timestamp) : windowStartIso
        )
        .lt('timestamp', windowEndIso)
        .order('timestamp', { ascending: true })
        .order('id', { ascending: true })

      if (cursor) {
        query = query.or(buildEventKeysetOrFilter(cursor))
      }

      return query.limit(pageSize) as PromiseLike<{
        data: ScoreEventWithTimestamp[] | null
        error: { message: string } | null
      }>
    }
  )

  if (error) {
    console.error(`[Activity] Events read failed (user ${userId}):`, error)
    return null
  }
  return bucketDailyScores(rows, days, now)
}
