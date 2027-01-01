import type { SupabaseClient } from '@supabase/supabase-js'
import {
  buildEventKeysetOrFilter,
  fetchAllEventPages,
  fetchAllEventPagesByCursor
} from '@/lib/eventsFetch'
import { getEventsIdentityColumn } from '@/lib/eventsIdentity'
import { ROLLUP_DAY_MS, previousUtcDate, sessionFocusRatio } from '@/lib/insightsRollup'
import {
  SCORE_POLICY,
  sessionizeEvents,
  type ScoreEventWithTimestamp,
  type ScoreSession
} from '@/lib/scoring'
import { addCalendarDays, calendarDateInTimeZone } from '@/lib/timeZone'
import { resolveToolName } from '@/lib/toolNames'
import type { DashboardRangeWindow } from './range'
import { localDateEndExclusiveUtcMs, localDateStartUtcMs } from './timezone'

/** Lookback before the coverage boundary: session gap (5m) plus the longest
 * plausible continuous session (2h) so boundary-spanning sessions rebuild. */
export const BOUNDARY_REBUILD_LOOKBACK_MS = SCORE_POLICY.sessionGapMs + 2 * 3_600_000

const PAGE_SIZE = 1_000
const MAX_PAGES = 100

export interface StoredUsageSessionRow {
  user_id?: number
  domain: string | null
  started_at: string
  ended_at?: string | null
  active_ms: number | string | null
  total_ms: number | string | null
  visits: number | string | null
  focus_ratio?: number | string | null
}

export interface NormalizedSession {
  domain: string
  tool: string
  startMs: number
  endMs: number
  activeMs: number
  wallMs: number
  visits: number
  focusRatio: number
  source: 'rollup' | 'live'
}

export interface SessionsSourceInfo {
  rollupThrough: string
  liveFrom: string
}

function finiteNonNegative(value: number | string | null | undefined): number {
  const numeric = Number(value ?? 0)
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 0
}

function clampRatio(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0
  return value >= 1 ? 1 : value
}

function normalizeStoredSession(row: StoredUsageSessionRow): NormalizedSession | null {
  const startMs = Date.parse(String(row.started_at ?? ''))
  if (!Number.isFinite(startMs)) return null
  const parsedEndedMs = row.ended_at ? Date.parse(String(row.ended_at)) : NaN

  const activeMs = finiteNonNegative(row.active_ms)
  const rawWallMs = Number(row.total_ms ?? 0)
  const wallMs = Math.max(
    activeMs,
    Number.isFinite(rawWallMs) && rawWallMs >= 0 ? rawWallMs : activeMs
  )
  const endMs = Number.isFinite(parsedEndedMs)
    ? Math.max(startMs, parsedEndedMs)
    : startMs + wallMs
  const domain = String(row.domain ?? '').toLowerCase()
  const ratioRaw = row.focus_ratio == null ? NaN : Number(row.focus_ratio)
  const focusRatio = Number.isFinite(ratioRaw)
    ? clampRatio(ratioRaw)
    : wallMs > 0
      ? clampRatio(activeMs / wallMs)
      : 0

  return {
    domain,
    tool: domain ? resolveToolName(domain) : '',
    startMs,
    endMs,
    activeMs,
    wallMs,
    visits: Math.round(finiteNonNegative(row.visits)),
    focusRatio,
    source: 'rollup'
  }
}

function normalizeLiveSession(session: ScoreSession): NormalizedSession {
  const ratio = sessionFocusRatio(session)
  const domain = String(session.domain || '').toLowerCase()
  return {
    domain,
    tool: resolveToolName(domain),
    startMs: session.startMs,
    endMs: session.endMs,
    activeMs: session.activeMs,
    wallMs: Math.max(session.wallMs, session.activeMs),
    visits: session.visits,
    focusRatio: ratio ?? 0,
    source: 'live'
  }
}

/** Boundary = start of UTC day after latest row's UTC day, capped at the start
 * of the previous UTC day. Null when usage_sessions has never been written. */
export function computeRollupCoverageBoundary(input: {
  latestStartedAt: string | number | null | undefined
  nowMs: number
}): number | null {
  if (input.latestStartedAt === null || input.latestStartedAt === undefined) return null
  const latestMs =
    typeof input.latestStartedAt === 'number'
      ? input.latestStartedAt
      : Date.parse(input.latestStartedAt)
  if (!Number.isFinite(latestMs)) return null

  const latestDate = new Date(latestMs)
  const latestUtcDayStartMs = Date.UTC(
    latestDate.getUTCFullYear(),
    latestDate.getUTCMonth(),
    latestDate.getUTCDate()
  )
  const afterLatestUtcMs = latestUtcDayStartMs + ROLLUP_DAY_MS
  const prevUtcDayStartMs = localDateStartUtcMs(previousUtcDate(input.nowMs), 'UTC')

  return Math.min(afterLatestUtcMs, prevUtcDayStartMs)
}

export async function loadRollupCoverageBoundary(
  supabase: SupabaseClient,
  nowMs: number = Date.now()
): Promise<number | null> {
  const { data, error } = await supabase
    .from('usage_sessions')
    .select('started_at')
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) {
    console.warn('[DashboardSessions] Coverage probe failed, falling back to live:', error.message)
    return null
  }

  const latestStartedAt = (data as { started_at?: string } | null)?.started_at ?? null
  return computeRollupCoverageBoundary({ latestStartedAt, nowMs })
}

/**
 * Merge stored usage_sessions and live sessionized raw events without double
 * counting across the coverage boundary.
 *
 * Ownership partitions purely on endMs with one half-open rule:
 * - rollup owns sessions with endMs strictly before boundaryMs
 * - live owns sessions with endMs at or after boundaryMs
 * A session crossing or touching the boundary rebuilds once from raw events;
 * a session entirely before the boundary takes its stored rollup row once.
 */
export function mergeDashboardSessions(input: {
  stored: StoredUsageSessionRow[]
  liveEvents: ScoreEventWithTimestamp[]
  boundaryMs: number | null
  timeZone: string
  minLocalDate?: string
  maxLocalDate?: string
}): NormalizedSession[] {
  const { boundaryMs, timeZone } = input
  const out: NormalizedSession[] = []
  const seenStored = new Set<string>()

  for (const row of input.stored) {
    const normalized = normalizeStoredSession(row)
    if (!normalized) continue
    if (boundaryMs !== null && normalized.endMs >= boundaryMs) {
      // Straddling or post-boundary: rebuilt from raw events below.
      continue
    }
    const key = `${normalized.domain}|${normalized.startMs}`
    if (seenStored.has(key)) continue
    seenStored.add(key)
    out.push(normalized)
  }

  const liveSessions = sessionizeEvents(input.liveEvents, SCORE_POLICY)
  for (const live of liveSessions) {
    if (!Number.isFinite(live.startMs) || !Number.isFinite(live.endMs)) continue
    if (boundaryMs !== null && live.endMs < boundaryMs) continue
    const normalized = normalizeLiveSession(live)
    // Guard against an upstream caller passing duplicated events that produce
    // an identical instant session already present in the stored set.
    const key = `${normalized.domain}|${normalized.startMs}`
    if (boundaryMs === null && seenStored.has(key)) continue
    out.push(normalized)
  }

  out.sort(
    (a, b) =>
      a.startMs - b.startMs ||
      a.domain.localeCompare(b.domain) ||
      a.endMs - b.endMs
  )

  if (!input.minLocalDate && !input.maxLocalDate) return out
  return out.filter((session) => {
    const localDate = calendarDateInTimeZone(session.startMs, timeZone)
    if (input.minLocalDate && localDate < input.minLocalDate) return false
    if (input.maxLocalDate && localDate > input.maxLocalDate) return false
    return true
  })
}

function normalizeEventRow(row: Record<string, unknown>): ScoreEventWithTimestamp {
  return {
    id: (row.id as number | string | undefined) ?? null,
    domain: String(row.domain ?? '').toLowerCase(),
    timestamp: String(row.timestamp ?? ''),
    active_ms: Number(row.active_ms ?? 0),
    total_ms: Number(row.total_ms ?? 0),
    visits: Number(row.visits ?? 0)
  }
}

export async function fetchBoundedUsageSessions(
  supabase: SupabaseClient,
  userId: number,
  lowerMs: number,
  upperExclusiveMs: number
): Promise<StoredUsageSessionRow[]> {
  if (upperExclusiveMs <= lowerMs) return []
  const startIso = new Date(lowerMs).toISOString()
  const endIso = new Date(upperExclusiveMs).toISOString()

  const { rows, error } = await fetchAllEventPages<StoredUsageSessionRow>(
    (from, to) =>
      supabase
        .from('usage_sessions')
        .select('domain, started_at, ended_at, active_ms, total_ms, visits, focus_ratio')
        .eq('user_id', userId)
        .gte('started_at', startIso)
        .lt('started_at', endIso)
        .order('started_at', { ascending: true })
        .range(from, to) as unknown as PromiseLike<{
        data: StoredUsageSessionRow[] | null
        error: { message: string } | null
      }>,
    { pageSize: PAGE_SIZE, maxPages: MAX_PAGES }
  )

  if (error) {
    throw new Error(`usage_sessions read failed: ${error}`)
  }
  return rows
}

export async function fetchBoundedUserEvents(
  supabase: SupabaseClient,
  userId: number,
  lowerMs: number,
  upperExclusiveMs: number
): Promise<ScoreEventWithTimestamp[]> {
  if (upperExclusiveMs <= lowerMs) return []
  const identityColumn = (await getEventsIdentityColumn(supabase)) ?? 'user_id'
  const startIso = new Date(lowerMs).toISOString()
  const endIso = new Date(upperExclusiveMs).toISOString()

  const { rows, error, truncated } = await fetchAllEventPagesByCursor<ScoreEventWithTimestamp>(
    (cursor, pageSize) => {
      let query = supabase
        .from('events_raw')
        .select('id, timestamp, domain, active_ms, total_ms, visits')
        .eq(identityColumn, userId)
        .gte('timestamp', startIso)
        .lt('timestamp', endIso)
        .order('timestamp', { ascending: true })
        .order('id', { ascending: true })

      if (cursor) {
        query = query.or(buildEventKeysetOrFilter(cursor))
      }

      return query.limit(pageSize) as unknown as PromiseLike<{
        data: ScoreEventWithTimestamp[] | null
        error: { message: string } | null
      }>
    },
    { pageSize: PAGE_SIZE, maxPages: MAX_PAGES }
  )

  if (error) {
    throw new Error(`events_raw read failed: ${error}`)
  }
  if (truncated) {
    console.warn(`[DashboardSessions] events_raw window read truncated (user ${userId})`)
  }
  return rows.map((row) => normalizeEventRow(row as unknown as Record<string, unknown>))
}

export interface DashboardSessionsData {
  /** Merged sessions whose local start day falls in [prevStart, end]. */
  sessions: NormalizedSession[]
  sessionsSource: SessionsSourceInfo
  boundaryMs: number | null
}

export interface MergedSessionsWindow {
  sessions: NormalizedSession[]
  events: ScoreEventWithTimestamp[]
  boundaryMs: number | null
}

/** Shared loader behind both the analytics summary and paginated sessions. */
export async function loadMergedSessionsWindow(
  supabase: SupabaseClient,
  userId: number,
  input: {
    timeZone: string
    minLocalDate: string
    maxLocalDate: string
    rawLowerMs?: number
    extraRawContextMs?: number
  },
  nowMs: number = Date.now()
): Promise<MergedSessionsWindow> {
  const boundaryMs = await loadRollupCoverageBoundary(supabase, nowMs)
  const localStartMs = localDateStartUtcMs(input.minLocalDate, input.timeZone)
  const endExclusiveMs = localDateEndExclusiveUtcMs(input.maxLocalDate, input.timeZone)
  const rawLowerMs =
    input.rawLowerMs ?? Math.max(0, localStartMs - (input.extraRawContextMs ?? 0))
  const storedUpperExclusiveMs =
    boundaryMs === null ? localStartMs : Math.min(boundaryMs, endExclusiveMs)
  const storedLowerMs = Math.min(localStartMs, rawLowerMs)

  const storedRowsPromise =
    boundaryMs === null
      ? Promise.resolve([] as StoredUsageSessionRow[])
      : fetchBoundedUsageSessions(supabase, userId, storedLowerMs, storedUpperExclusiveMs)

  const [storedRows, rawEvents] = await Promise.all([
    storedRowsPromise,
    fetchBoundedUserEvents(supabase, userId, rawLowerMs, endExclusiveMs)
  ])

  const sessions = mergeDashboardSessions({
    stored: storedRows,
    liveEvents: rawEvents,
    boundaryMs,
    timeZone: input.timeZone,
    minLocalDate: input.minLocalDate,
    maxLocalDate: input.maxLocalDate
  })

  return { sessions, events: rawEvents, boundaryMs }
}

export async function loadSessionsInRange(
  supabase: SupabaseClient,
  userId: number,
  window: DashboardRangeWindow,
  nowMs: number = Date.now()
): Promise<NormalizedSession[]> {
  const result = await loadMergedSessionsWindow(
    supabase,
    userId,
    {
      timeZone: window.timeZone,
      minLocalDate: window.start,
      maxLocalDate: window.end,
      extraRawContextMs: SCORE_POLICY.sessionGapMs
    },
    nowMs
  )
  return result.sessions
}

export async function loadDashboardSessions(
  supabase: SupabaseClient,
  userId: number,
  window: DashboardRangeWindow,
  nowMs: number = Date.now()
): Promise<DashboardSessionsData> {
  const timeZone = window.timeZone
  const { sessions, boundaryMs } = await loadMergedSessionsWindow(
    supabase,
    userId,
    {
      timeZone,
      minLocalDate: window.prevStart,
      maxLocalDate: window.end,
      rawLowerMs: localDateStartUtcMs(window.prevStart, timeZone)
    },
    nowMs
  )

  const liveFromLocalDate =
    boundaryMs === null
      ? calendarDateInTimeZone(nowMs, timeZone)
      : calendarDateInTimeZone(boundaryMs, timeZone)

  return {
    sessions,
    boundaryMs,
    sessionsSource: {
      rollupThrough: addCalendarDays(liveFromLocalDate, -1),
      liveFrom: liveFromLocalDate
    }
  }
}
