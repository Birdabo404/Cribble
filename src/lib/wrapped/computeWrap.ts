import type { SupabaseClient } from '@supabase/supabase-js'
import { getEventsIdentityColumn } from '@/lib/eventsIdentity'
import {
  applyEventKeysetCursor,
  fetchAllEventPagesByCursor
} from '@/lib/eventsFetch'
import { addCalendarDays } from '@/lib/timeZone'
import {
  buildDailyBuckets,
  buildWrapUser,
  computeBrowserTotals,
  computeBusiestDay,
  computeDailyFill,
  computeLongestStreak,
  computePeakHour,
  computePersona,
  computeRank,
  computeTokensSummary,
  computeTopTools,
  filterAgentRowsInRange,
  filterEventsInLocalRange,
  resolveWrapTimezone,
  type WrapAgentUsageRow,
  type WrapEventRow,
  type WrapRange,
  type WrapUserRow
} from './aggregate'
import type { WrapData } from './types'

export type { WrapRange } from './aggregate'
export { WRAP_2026_RANGE } from './aggregate'

const AGENT_PAGE_SIZE = 1_000
const MAX_AGENT_PAGES = 100

const EVENTS_SELECT = 'id, timestamp, domain, active_ms, total_ms, visits'
const AGENT_USAGE_SELECT =
  'date, client_id, total_tokens, cost_usd, agents, models, timezone, ingested_at'
const USER_SELECT =
  'id, twitter_username, twitter_name, twitter_profile_image, subscription_tier, status, metadata'

export type ComputeWrapOptions = {
  nowMs?: number
}

export async function fetchWrapBrowserEvents(
  supabase: SupabaseClient,
  userId: number,
  range: Pick<WrapRange, 'start' | 'end'>
): Promise<WrapEventRow[]> {
  const column = await getEventsIdentityColumn(supabase)
  if (!column) return []

  const utcStart = `${addCalendarDays(range.start, -1)}T00:00:00.000Z`
  const utcEnd = `${addCalendarDays(range.end, 2)}T00:00:00.000Z`

  const { rows, error } = await fetchAllEventPagesByCursor<WrapEventRow>(
    (cursor, pageSize) =>
      applyEventKeysetCursor(
        supabase
          .from('events_raw')
          .select(EVENTS_SELECT)
          .eq(column, userId)
          .gte('timestamp', utcStart)
          .lt('timestamp', utcEnd)
          .order('timestamp', { ascending: true })
          .order('id', { ascending: true }),
        cursor,
        pageSize
      ) as unknown as PromiseLike<{
        data: WrapEventRow[] | null
        error: { message: string } | null
      }>
  )

  if (error) {
    throw new Error(`Failed to load wrapped browser events: ${error}`)
  }
  return rows
}

export async function fetchWrapAgentUsage(
  supabase: SupabaseClient,
  userId: number,
  range: Pick<WrapRange, 'start' | 'end'>
): Promise<WrapAgentUsageRow[]> {
  const rows: WrapAgentUsageRow[] = []

  for (let page = 0; page < MAX_AGENT_PAGES; page += 1) {
    const start = page * AGENT_PAGE_SIZE
    const { data, error } = await supabase
      .from('agent_usage_daily')
      .select(AGENT_USAGE_SELECT)
      .eq('user_id', userId)
      .gte('date', range.start)
      .lte('date', range.end)
      .order('date', { ascending: true })
      .order('client_id', { ascending: true })
      .range(start, start + AGENT_PAGE_SIZE - 1)

    if (error) {
      throw new Error(`Failed to load wrapped token usage: ${error.message}`)
    }

    const pageRows = (data ?? []) as unknown as WrapAgentUsageRow[]
    rows.push(...pageRows)
    if (pageRows.length < AGENT_PAGE_SIZE) return rows
  }

  throw new Error('Wrapped token usage window exceeded the safe query limit')
}

export async function fetchWrapTimezone(
  supabase: SupabaseClient,
  userId: number
): Promise<string> {
  const { data, error } = await supabase
    .from('agent_usage_daily')
    .select('timezone')
    .eq('user_id', userId)
    .not('timezone', 'is', null)
    .order('ingested_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) {
    console.warn(`[Wrapped] Timezone lookup failed for user ${userId}:`, error.message)
    return 'UTC'
  }
  return resolveWrapTimezone(
    (data as { timezone?: string | null } | null)?.timezone
  )
}

export async function fetchWrapUser(
  supabase: SupabaseClient,
  userId: number
): Promise<WrapUserRow> {
  const { data, error } = await supabase
    .from('users')
    .select(USER_SELECT)
    .eq('id', userId)
    .maybeSingle()

  if (error || !data) {
    throw new Error(`Failed to load wrapped user ${userId}`)
  }
  return data as unknown as WrapUserRow
}

export async function fetchWrapRank(
  supabase: SupabaseClient,
  userId: number
): Promise<{ position: number | null; outOf: number | null }> {
  const [rankRes, countRes] = await Promise.all([
    supabase
      .from('leaderboard_ranks')
      .select('rank')
      .eq('user_id', userId)
      .maybeSingle(),
    supabase
      .from('leaderboard_ranks')
      .select('user_id', { count: 'exact', head: true })
  ])

  const position =
    !rankRes.error && rankRes.data?.rank != null
      ? Number(rankRes.data.rank)
      : null
  const outOf =
    !countRes.error && countRes.count !== null ? Number(countRes.count) : null
  return { position, outOf }
}

export function assembleWrapData(input: {
  user: WrapUserRow
  range: WrapRange
  timezone: string
  events: WrapEventRow[]
  agentRows: WrapAgentUsageRow[]
  rankPosition: number | null
  rankOutOf: number | null
  nowMs: number
}): WrapData {
  const { range, timezone, nowMs } = input
  const filtered = filterEventsInLocalRange(
    input.events,
    timezone,
    range.start,
    range.end
  )
  const filteredEvents = filtered.map((entry) => entry.event)
  const validAgentRows = filterAgentRowsInRange(
    input.agentRows,
    range.start,
    range.end
  )

  const browserTotals = computeBrowserTotals(filteredEvents)
  const buckets = buildDailyBuckets(filtered, validAgentRows)
  const dailyFill = computeDailyFill({
    buckets,
    start: range.start,
    end: range.end,
    timezone,
    nowMs
  })
  const empty = dailyFill.activeDays === 0

  const totals = {
    activeMs: browserTotals.activeMs,
    activeDays: dailyFill.activeDays,
    sessions: browserTotals.sessions,
    visits: browserTotals.visits
  }

  if (empty) {
    return {
      version: 1,
      user: buildWrapUser(input.user),
      range: {
        kind: range.kind,
        label: range.label,
        start: range.start,
        end: range.end,
        timezone,
        trackedSince: null
      },
      totals,
      topTools: [],
      busiestDay: null,
      longestStreak: null,
      peakHour: null,
      tokens: null,
      rank: null,
      daily: [],
      persona: null,
      empty: true
    }
  }

  const topTools = computeTopTools(filteredEvents)
  const peakHour = computePeakHour(filteredEvents, timezone)
  const tokens = computeTokensSummary(validAgentRows)
  const rank = computeRank({
    kind: range.kind,
    start: range.start,
    end: range.end,
    empty,
    position: input.rankPosition,
    outOf: input.rankOutOf
  })

  return {
    version: 1,
    user: buildWrapUser(input.user),
    range: {
      kind: range.kind,
      label: range.label,
      start: range.start,
      end: range.end,
      timezone,
      trackedSince: dailyFill.trackedSince
    },
    totals,
    topTools,
    busiestDay: computeBusiestDay(dailyFill.daily),
    longestStreak: computeLongestStreak(dailyFill.daily),
    peakHour,
    tokens,
    rank,
    daily: dailyFill.daily,
    persona: computePersona({ empty, totals, tokens, peakHour, topTools }),
    empty: false
  }
}

export async function computeWrap(
  supabase: SupabaseClient,
  userId: number,
  range: WrapRange,
  options?: ComputeWrapOptions
): Promise<WrapData> {
  const nowMs = options?.nowMs ?? Date.now()
  const isCurrentYearWrap =
    range.kind === 'year' &&
    range.start === '2026-01-01' &&
    range.end === '2026-12-31'

  const [user, timezone, events, agentRows, rank] = await Promise.all([
    fetchWrapUser(supabase, userId),
    fetchWrapTimezone(supabase, userId),
    fetchWrapBrowserEvents(supabase, userId, range),
    fetchWrapAgentUsage(supabase, userId, range),
    isCurrentYearWrap
      ? fetchWrapRank(supabase, userId)
      : Promise.resolve({ position: null, outOf: null })
  ])

  return assembleWrapData({
    user,
    range,
    timezone,
    events,
    agentRows,
    rankPosition: rank.position,
    rankOutOf: rank.outOf,
    nowMs
  })
}
