import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAllEventPages } from '@/lib/eventsFetch'
import { median } from '@/lib/insightsRollup'
import {
  SCORE_POLICY,
  normalizeLegacyEventValues,
  scoreFromEvents,
  type ScoreEventWithTimestamp
} from '@/lib/scoring'
import {
  addExactDecimals,
  addExactIntegers,
  decimalToApproxNumber,
  exactDecimal,
  exactInteger,
  exactIntegerToSafeNumber,
  tokenAgentLabel
} from '@/lib/tokenLeaderboard'
import { rankToolsFromEvents, type RankedTool } from '@/lib/topTools'
import { resolveToolName } from '@/lib/toolNames'
import { resolveToolTaxonomy } from '@/lib/toolTaxonomy'
import { addCalendarDays, calendarDateInTimeZone } from '@/lib/timeZone'
import type { AgentUsageDailyRow } from '@/lib/userTokenUsage'
import { TOP_TOOLS_ROLLUP_LIMIT } from '@/lib/userStats'
import { filterEventsInLocalRange, isValidWrapDate } from '@/lib/wrapped/aggregate'
import { toRangeResponsePart } from './range'
import type { DashboardRangeResponsePart, DashboardRangeWindow } from './range'
import { loadMergedSessionsWindow } from './sessions'
import type { NormalizedSession, SessionsSourceInfo } from './sessions'
import {
  hourInTimeZone,
  weekdayIndexForLocalDate,
  type DashboardTimezoneSource
} from './timezone'
import type { DailyCsvRowValues } from './csv'

export type DashboardAgentUsageRow = AgentUsageDailyRow

export type SessionLengthBucket = '<1m' | '1-5m' | '5-15m' | '15-30m' | '30m+'

export const SESSION_LENGTH_BUCKETS: readonly SessionLengthBucket[] = [
  '<1m',
  '1-5m',
  '5-15m',
  '15-30m',
  '30m+'
]

export interface DashboardKpis {
  activeMs: { value: number; prev: number; changePct: number | null }
  activeDays: { value: number; prev: number; change: number }
  sessions: { value: number; prev: number; changePct: number | null }
  focusPct: { value: number; prev: number; changePts: number }
  visits: { value: number; prev: number; change: number }
  toolsUsed: { value: number; prev: number; change: number }
}

export interface DashboardDailyPoint {
  date: string
  activeMs: number
  visits: number
  score: number
  sessions: number
  tools: Array<{ name: string; activeMs: number }>
}

export interface DashboardToolRow {
  name: string
  domain: string
  vendor: string
  category: string
  score: number
  sharePct: number
  prevSharePct: number
  shareChangePts: number
  activeMs: number
  visits: number
  sessions: number
}

export interface DashboardOtherTools {
  count: number
  score: number
  sharePct: number
  activeMs: number
  visits: number
  sessions: number
}

export interface DashboardPatterns {
  hours: Array<{ hour: number; activeMs: number; avgActiveMs: number }>
  weekdays: Array<{ weekday: number; activeMs: number; avgActiveMs: number; days: number }>
  peakWindow: { startHour: number; endHour: number; sharePct: number } | null
  sessionLengths: Array<{ bucket: SessionLengthBucket; count: number }>
  medianSessionActiveMs: number
  deepSessions: number
  shortSessions: number
  toolSwitches: number
}

export interface DashboardTokensSummary {
  connected: boolean
  totalTokens: number
  prevTotalTokens: number
  estimatedCostUsd: number
  costSelfReported: boolean
  cacheHitPct: number
  topAgent: string | null
  topModel: string | null
}

export interface DashboardAnalyticsResponse {
  success: true
  range: DashboardRangeResponsePart
  timezone: string
  timezoneSource: DashboardTimezoneSource
  kpis: DashboardKpis
  daily: DashboardDailyPoint[]
  prevDailyAverageActiveMs: number
  tools: DashboardToolRow[]
  otherTools: DashboardOtherTools | null
  patterns: DashboardPatterns
  tokens: DashboardTokensSummary | null
  sessionsSource: SessionsSourceInfo
}

const MINUTE_MS = 60_000
const TOOL_SWITCH_WINDOW_MS = 30 * MINUTE_MS
const PEAK_WINDOW_HOURS = 3
const AGENT_USAGE_PAGE_SIZE = 1_000
const MAX_AGENT_USAGE_PAGES = 50

const AGENT_USAGE_SELECT =
  'date, client_id, input_tokens, output_tokens, cache_creation_tokens, cache_read_tokens, total_tokens, cost_usd, agents, models, cli_version, ingested_at'

function round1(value: number): number {
  if (!Number.isFinite(value)) return 0
  const rounded = Math.round(value * 10) / 10
  return Object.is(rounded, -0) ? 0 : rounded
}

function round2(value: number): number {
  if (!Number.isFinite(value)) return 0
  const rounded = Math.round(value * 100) / 100
  return Object.is(rounded, -0) ? 0 : rounded
}

export function computeChangePct(value: number, prev: number): number | null {
  if (prev === 0 || !Number.isFinite(prev)) return null
  return round2(((value - prev) / prev) * 100)
}

function scoreSharePct(score: number, totalScore: number): number {
  return totalScore > 0 ? round2((score / totalScore) * 100) : 0
}

/** focusPct = sum(session activeMs) / sum(session wallMs) * 100, 0 to 100. */
export function computeFocusPct(
  sessions: Array<Pick<NormalizedSession, 'activeMs' | 'wallMs'>>
): number {
  let activeMs = 0
  let wallMs = 0
  for (const session of sessions) {
    activeMs += session.activeMs
    wallMs += session.wallMs
  }
  if (wallMs <= 0) return 0
  return round2(Math.min(100, Math.max(0, (activeMs / wallMs) * 100)))
}

export function sessionLengthBucket(activeMs: number): SessionLengthBucket {
  if (activeMs < MINUTE_MS) return '<1m'
  if (activeMs < 5 * MINUTE_MS) return '1-5m'
  if (activeMs < 15 * MINUTE_MS) return '5-15m'
  if (activeMs < 30 * MINUTE_MS) return '15-30m'
  return '30m+'
}

function filterAgentRowsBySourceDate<T extends { date: string }>(
  rows: T[],
  start: string,
  end: string
): T[] {
  return rows.filter(
    (row) =>
      isValidWrapDate(row.date) &&
      row.date >= start &&
      row.date <= end
  )
}

function sessionsByLocalStartDate(
  sessions: NormalizedSession[],
  timezone: string,
  minDate: string,
  maxDate: string
): Map<string, NormalizedSession[]> {
  const byDay = new Map<string, NormalizedSession[]>()
  const ordered = [...sessions].sort(
    (a, b) => a.startMs - b.startMs || a.domain.localeCompare(b.domain) || a.endMs - b.endMs
  )
  for (const session of ordered) {
    const localDate = calendarDateInTimeZone(session.startMs, timezone)
    if (localDate < minDate || localDate > maxDate) continue
    const list = byDay.get(localDate)
    if (list) list.push(session)
    else byDay.set(localDate, [session])
  }
  return byDay
}

function summarizeOneDay(input: {
  date: string
  events: ScoreEventWithTimestamp[]
  sessions: NormalizedSession[]
}): DashboardDailyPoint {
  let activeMs = 0
  let visits = 0
  for (const event of input.events) {
    const normalized = normalizeLegacyEventValues(event)
    activeMs += normalized.activeMs
    visits += normalized.visits
  }

  const byTool = new Map<
    string,
    { name: string; activeMs: number; visits: number; events: ScoreEventWithTimestamp[] }
  >()
  for (const event of input.events) {
    const domain = String(event.domain || '').toLowerCase()
    if (!domain) continue
    const name = resolveToolName(domain)
    const existing = byTool.get(name) ?? { name, activeMs: 0, visits: 0, events: [] }
    const normalized = normalizeLegacyEventValues(event)
    existing.activeMs += normalized.activeMs
    existing.visits += normalized.visits
    existing.events.push(event)
    byTool.set(name, existing)
  }

  const rankedTools = [...byTool.values()]
    .map((entry) => ({
      name: entry.name,
      activeMs: entry.activeMs,
      score: scoreFromEvents(entry.events)
    }))
    .filter((entry) => entry.activeMs > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.activeMs - a.activeMs ||
        a.name.localeCompare(b.name)
    )
    .map(({ name, activeMs }) => ({ name, activeMs }))

  return {
    date: input.date,
    activeMs,
    visits,
    score: scoreFromEvents(input.events),
    sessions: input.sessions.length,
    tools: rankedTools
  }
}

function primaryDomainForTool(
  events: ScoreEventWithTimestamp[],
  toolName: string
): string {
  const byDomain = new Map<string, { domain: string; activeMs: number; visits: number }>()
  for (const event of events) {
    const domain = String(event.domain || '').toLowerCase()
    if (!domain || resolveToolName(domain) !== toolName) continue
    const entry = byDomain.get(domain) ?? { domain, activeMs: 0, visits: 0 }
    const n = normalizeLegacyEventValues(event)
    entry.activeMs += n.activeMs
    entry.visits += n.visits
    byDomain.set(domain, entry)
  }
  const sorted = [...byDomain.values()].sort(
    (a, b) =>
      b.activeMs - a.activeMs ||
      b.visits - a.visits ||
      a.domain.localeCompare(b.domain)
  )
  return sorted[0]?.domain ?? ''
}

export function buildToolsRows(input: {
  currentEvents: ScoreEventWithTimestamp[]
  prevEvents: ScoreEventWithTimestamp[]
  currentSessions: NormalizedSession[]
}): DashboardToolRow[] {
  const currentRanked = rankToolsFromEvents(input.currentEvents)
  const prevRanked = rankToolsFromEvents(input.prevEvents)

  const prevByName = new Map<string, RankedTool>()
  for (const tool of prevRanked) prevByName.set(tool.name, tool)
  const prevTotalScore = prevRanked.reduce((sum, tool) => sum + tool.score, 0)
  const totalScore = currentRanked.reduce((sum, tool) => sum + tool.score, 0)

  const sessionsByTool = new Map<string, number>()
  for (const session of input.currentSessions) {
    const name = session.tool || resolveToolName(session.domain)
    sessionsByTool.set(name, (sessionsByTool.get(name) ?? 0) + 1)
  }

  return currentRanked.slice(0, TOP_TOOLS_ROLLUP_LIMIT).map((tool) => {
    const domain = primaryDomainForTool(input.currentEvents, tool.name)
    const taxonomy = resolveToolTaxonomy(domain || null)
    const sharePct = scoreSharePct(tool.score, totalScore)
    const prevScore = prevByName.get(tool.name)?.score ?? 0
    const prevSharePct = scoreSharePct(prevScore, prevTotalScore)

    return {
      name: tool.name,
      domain,
      vendor: taxonomy.vendor,
      category: taxonomy.category,
      score: tool.score,
      sharePct,
      prevSharePct,
      shareChangePts: round2(sharePct - prevSharePct),
      activeMs: tool.active_ms,
      visits: tool.visits,
      sessions: sessionsByTool.get(tool.name) ?? 0
    }
  })
}

export function buildOtherToolsSummary(input: {
  currentEvents: ScoreEventWithTimestamp[]
  currentSessions: NormalizedSession[]
}): DashboardOtherTools | null {
  const ranked = rankToolsFromEvents(input.currentEvents)
  const others = ranked.slice(TOP_TOOLS_ROLLUP_LIMIT)
  if (others.length === 0) return null

  const otherToolNames = new Set(others.map((tool) => tool.name))
  const totalScore = ranked.reduce((sum, tool) => sum + tool.score, 0)
  const score = others.reduce((sum, tool) => sum + tool.score, 0)
  const activeMs = others.reduce((sum, tool) => sum + tool.active_ms, 0)
  const visits = others.reduce((sum, tool) => sum + tool.visits, 0)
  const sessions = input.currentSessions.reduce((sum, session) => {
    const name = session.tool || resolveToolName(session.domain)
    return sum + (otherToolNames.has(name) ? 1 : 0)
  }, 0)

  return {
    count: others.length,
    score,
    sharePct: scoreSharePct(score, totalScore),
    activeMs,
    visits,
    sessions
  }
}

export function computeToolSwitches(sessions: NormalizedSession[]): number {
  const ordered = [...sessions].sort(
    (a, b) => a.startMs - b.startMs || a.domain.localeCompare(b.domain)
  )
  let switches: number = 0
  for (let i = 1; i < ordered.length; i += 1) {
    const previous = ordered[i - 1]
    const current = ordered[i]
    const prevTool = previous.tool || resolveToolName(previous.domain)
    const currTool = current.tool || resolveToolName(current.domain)
    const gapMs = current.startMs - previous.startMs
    if (prevTool !== currTool && gapMs >= 0 && gapMs <= TOOL_SWITCH_WINDOW_MS) {
      switches += 1
    }
  }
  return switches
}

function computePatterns(input: {
  currentLocalItems: Array<{ event: ScoreEventWithTimestamp; tsMs: number; localDate: string }>
  currentSessions: NormalizedSession[]
  timezone: string
  totalDays: number
  startDate: string
}): DashboardPatterns {
  const rawActiveByHour = new Array<number>(24).fill(0)
  for (const item of input.currentLocalItems) {
    rawActiveByHour[hourInTimeZone(item.tsMs, input.timezone)] +=
      normalizeLegacyEventValues(item.event).activeMs
  }
  const hourTotal = rawActiveByHour.reduce((sum, value) => sum + value, 0)
  const hours = rawActiveByHour.map((activeMs, hour) => ({
    hour,
    activeMs,
    avgActiveMs: input.totalDays > 0 ? round1(activeMs / input.totalDays) : 0
  }))

  const weekdayActiveMs = new Array<number>(7).fill(0)
  const weekdayCounts = new Array<number>(7).fill(0)
  for (const item of input.currentLocalItems) {
    weekdayActiveMs[weekdayIndexForLocalDate(item.localDate)] +=
      normalizeLegacyEventValues(item.event).activeMs
  }
  for (let i = 0; i < input.totalDays; i += 1) {
    const date = addCalendarDays(input.startDate, i)
    weekdayCounts[weekdayIndexForLocalDate(date)] += 1
  }
  const weekdays = Array.from({ length: 7 }, (_, weekday) => {
    const days = weekdayCounts[weekday]
    const activeMs = weekdayActiveMs[weekday]
    return {
      weekday,
      activeMs,
      avgActiveMs: days > 0 ? round1(activeMs / days) : 0,
      days
    }
  })

  let peakWindow: DashboardPatterns['peakWindow'] = null
  if (hourTotal > 0) {
    let bestStart = 0
    let bestSum = -1
    for (let start = 0; start <= 24 - PEAK_WINDOW_HOURS; start += 1) {
      const sum =
        rawActiveByHour[start] +
        rawActiveByHour[start + 1] +
        rawActiveByHour[start + 2]
      if (sum > bestSum) {
        bestSum = sum
        bestStart = start
      }
    }
    peakWindow = {
      startHour: bestStart,
      endHour: (bestStart + PEAK_WINDOW_HOURS) % 24,
      sharePct: round2((bestSum / hourTotal) * 100)
    }
  }

  const lengthCounts: Record<SessionLengthBucket, number> = {
    '<1m': 0,
    '1-5m': 0,
    '5-15m': 0,
    '15-30m': 0,
    '30m+': 0
  }
  let deepSessions = 0
  let shortSessions = 0
  for (const session of input.currentSessions) {
    lengthCounts[sessionLengthBucket(session.activeMs)] += 1
    if (session.activeMs >= SCORE_POLICY.deepSessionThresholdMs) deepSessions += 1
    if (session.activeMs < SCORE_POLICY.shortSessionThresholdMs) shortSessions += 1
  }

  const medianValue = median(input.currentSessions.map((session) => session.activeMs))

  return {
    hours,
    weekdays,
    peakWindow,
    sessionLengths: SESSION_LENGTH_BUCKETS.map((bucket) => ({
      bucket,
      count: lengthCounts[bucket]
    })),
    medianSessionActiveMs: medianValue === null ? 0 : Math.round(medianValue),
    deepSessions,
    shortSessions,
    toolSwitches: computeToolSwitches(input.currentSessions)
  }
}

function cleanNameForUsage(value: unknown): string | null {
  if (typeof value !== 'string') return null
  // eslint-disable-next-line no-control-regex
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, '').trim()
  if (!cleaned) return null
  return [...cleaned].slice(0, 80).join('')
}

function rowAgentsLabels(row: DashboardAgentUsageRow): string[] {
  if (!Array.isArray(row.agents)) return []
  const labels = new Set<string>()
  for (const item of row.agents) {
    if (typeof item !== 'string') continue
    const label = tokenAgentLabel(item)
    if (label) labels.add(label)
  }
  return [...labels]
}

function rowModelsLabels(row: DashboardAgentUsageRow): string[] {
  if (!Array.isArray(row.models)) return []
  const byLower = new Map<string, string>()
  for (const item of row.models) {
    const cleaned = cleanNameForUsage(item)
    if (!cleaned) continue
    const key = cleaned.toLowerCase()
    if (!byLower.has(key)) byLower.set(key, cleaned)
  }
  return [...byLower.values()]
}

function topLabelByPresence(
  entries: Array<{ label: string; date: string }>
): string | null {
  const datesByLabel = new Map<string, Set<string>>()
  for (const entry of entries) {
    let set = datesByLabel.get(entry.label)
    if (!set) {
      set = new Set<string>()
      datesByLabel.set(entry.label, set)
    }
    set.add(entry.date)
  }
  const sorted = [...datesByLabel.entries()].sort(
    ([labelA, daysA], [labelB, daysB]) =>
      daysB.size - daysA.size || labelA.localeCompare(labelB)
  )
  return sorted[0]?.[0] ?? null
}

export function buildTokensSummary(input: {
  currentRows: DashboardAgentUsageRow[]
  prevRows: DashboardAgentUsageRow[]
  connected: boolean
}): DashboardTokensSummary | null {
  if (!input.connected) return null

  let totalTokensExact = '0'
  let prevTotalTokensExact = '0'
  let inputTokensExact = '0'
  let cacheReadTokensExact = '0'
  let costExact = '0'

  const agentPresence: Array<{ label: string; date: string }> = []
  const modelPresence: Array<{ label: string; date: string }> = []

  for (const row of input.currentRows) {
    totalTokensExact = addExactIntegers(totalTokensExact, exactInteger(row.total_tokens))
    inputTokensExact = addExactIntegers(inputTokensExact, exactInteger(row.input_tokens))
    cacheReadTokensExact = addExactIntegers(
      cacheReadTokensExact,
      exactInteger(row.cache_read_tokens)
    )
    costExact = addExactDecimals(costExact, exactDecimal(row.cost_usd))

    for (const agent of rowAgentsLabels(row)) {
      agentPresence.push({ label: agent, date: row.date })
    }
    for (const model of rowModelsLabels(row)) {
      modelPresence.push({ label: model, date: row.date })
    }
  }

  for (const row of input.prevRows) {
    prevTotalTokensExact = addExactIntegers(prevTotalTokensExact, exactInteger(row.total_tokens))
  }

  const denominator = Number(inputTokensExact) + Number(cacheReadTokensExact)

  return {
    connected: true,
    totalTokens: Number(totalTokensExact),
    prevTotalTokens: Number(prevTotalTokensExact),
    estimatedCostUsd: round2(decimalToApproxNumber(costExact)),
    costSelfReported: true,
    cacheHitPct: denominator > 0 ? round2((Number(cacheReadTokensExact) / denominator) * 100) : 0,
    topAgent: topLabelByPresence(agentPresence),
    topModel: topLabelByPresence(modelPresence)
  }
}

export interface ComputeDashboardAnalyticsInput {
  window: DashboardRangeWindow
  events: ScoreEventWithTimestamp[]
  sessions: NormalizedSession[]
  sessionsSource: SessionsSourceInfo
  agentRows: DashboardAgentUsageRow[]
  hasAgentUsage: boolean
  timezone: string
  timezoneSource: DashboardTimezoneSource
}

export function computeDashboardAnalytics(
  input: ComputeDashboardAnalyticsInput
): DashboardAnalyticsResponse {
  const { window, timezone } = input

  const currentLocalItems = filterEventsInLocalRange(input.events, timezone, window.start, window.end)
  const prevLocalItems = filterEventsInLocalRange(input.events, timezone, window.prevStart, window.prevEnd)
  const currentEvents = currentLocalItems.map((item) => item.event)
  const prevEvents = prevLocalItems.map((item) => item.event)

  const currentEventsByDate = new Map<string, ScoreEventWithTimestamp[]>()
  for (const item of currentLocalItems) {
    const list = currentEventsByDate.get(item.localDate)
    if (list) list.push(item.event)
    else currentEventsByDate.set(item.localDate, [item.event])
  }
  const prevEventsByDate = new Map<string, ScoreEventWithTimestamp[]>()
  for (const item of prevLocalItems) {
    const list = prevEventsByDate.get(item.localDate)
    if (list) list.push(item.event)
    else prevEventsByDate.set(item.localDate, [item.event])
  }

  const currentSessionsByDate = sessionsByLocalStartDate(input.sessions, timezone, window.start, window.end)
  const prevSessionsByDate = sessionsByLocalStartDate(input.sessions, timezone, window.prevStart, window.prevEnd)

  const currentSessions = [...currentSessionsByDate.values()].flat()
  const prevSessions = [...prevSessionsByDate.values()].flat()

  const daily: DashboardDailyPoint[] = []
  const prevDaily: DashboardDailyPoint[] = []
  for (let i = 0; i < window.days; i += 1) {
    const date = addCalendarDays(window.start, i)
    const prevDate = addCalendarDays(window.prevStart, i)
    daily.push(
      summarizeOneDay({
        date,
        events: currentEventsByDate.get(date) ?? [],
        sessions: currentSessionsByDate.get(date) ?? []
      })
    )
    prevDaily.push(
      summarizeOneDay({
        date: prevDate,
        events: prevEventsByDate.get(prevDate) ?? [],
        sessions: prevSessionsByDate.get(prevDate) ?? []
      })
    )
  }

  const activeMsValue = daily.reduce((sum, day) => sum + day.activeMs, 0)
  const activeMsPrev = prevDaily.reduce((sum, day) => sum + day.activeMs, 0)
  const activeDaysValue = daily.filter((day) => day.activeMs > 0).length
  const activeDaysPrev = prevDaily.filter((day) => day.activeMs > 0).length
  const visitsValue = daily.reduce((sum, day) => sum + day.visits, 0)
  const visitsPrev = prevDaily.reduce((sum, day) => sum + day.visits, 0)

  const focusCurrent = computeFocusPct(currentSessions)
  const focusPrev = computeFocusPct(prevSessions)
  const rankedCurrentCount = rankToolsFromEvents(currentEvents).length
  const rankedPrevCount = rankToolsFromEvents(prevEvents).length

  const kpis: DashboardKpis = {
    activeMs: {
      value: activeMsValue,
      prev: activeMsPrev,
      changePct: computeChangePct(activeMsValue, activeMsPrev)
    },
    activeDays: {
      value: activeDaysValue,
      prev: activeDaysPrev,
      change: activeDaysValue - activeDaysPrev
    },
    sessions: {
      value: currentSessions.length,
      prev: prevSessions.length,
      changePct: computeChangePct(currentSessions.length, prevSessions.length)
    },
    focusPct: {
      value: focusCurrent,
      prev: focusPrev,
      changePts: round2(focusCurrent - focusPrev)
    },
    visits: {
      value: visitsValue,
      prev: visitsPrev,
      change: visitsValue - visitsPrev
    },
    toolsUsed: {
      value: rankedCurrentCount,
      prev: rankedPrevCount,
      change: rankedCurrentCount - rankedPrevCount
    }
  }

  const currentAgent = filterAgentRowsBySourceDate(input.agentRows, window.start, window.end)
  const prevAgent = filterAgentRowsBySourceDate(input.agentRows, window.prevStart, window.prevEnd)

  return {
    success: true,
    range: toRangeResponsePart(window),
    timezone,
    timezoneSource: input.timezoneSource,
    kpis,
    daily,
    prevDailyAverageActiveMs: window.days > 0 ? round2(activeMsPrev / window.days) : 0,
    tools: buildToolsRows({ currentEvents, prevEvents, currentSessions }),
    otherTools: buildOtherToolsSummary({ currentEvents, currentSessions }),
    patterns: computePatterns({
      currentLocalItems,
      currentSessions,
      timezone,
      totalDays: window.days,
      startDate: window.start
    }),
    tokens: buildTokensSummary({
      currentRows: currentAgent,
      prevRows: prevAgent,
      connected: input.hasAgentUsage
    }),
    sessionsSource: input.sessionsSource
  }
}

export function computeDailyCsvRows(input: {
  daily: DashboardDailyPoint[]
  window: DashboardRangeWindow
  timezone: string
  sessions: NormalizedSession[]
  agentRows: DashboardAgentUsageRow[]
  hasAgentUsage: boolean
}): DailyCsvRowValues[] {
  const sessionsByDate = sessionsByLocalStartDate(
    input.sessions,
    input.timezone,
    input.window.start,
    input.window.end
  )
  const tokensByDate = new Map<string, { tokens: string; cost: string }>()
  if (input.hasAgentUsage) {
    for (const row of input.agentRows) {
      if (!isValidWrapDate(row.date)) continue
      const entry = tokensByDate.get(row.date) ?? { tokens: '0', cost: '0' }
      entry.tokens = addExactIntegers(entry.tokens, exactInteger(row.total_tokens))
      entry.cost = addExactDecimals(entry.cost, exactDecimal(row.cost_usd))
      tokensByDate.set(row.date, entry)
    }
  }

  return input.daily.map((day) => {
    const daySessions = sessionsByDate.get(day.date) ?? []
    const tokenEntry = tokensByDate.get(day.date)
    const tokensExact = tokenEntry?.tokens ?? '0'
    return {
      date: day.date,
      activeMinutes: round2(day.activeMs / MINUTE_MS),
      visits: day.visits,
      score: day.score,
      sessions: day.sessions,
      focusPct: computeFocusPct(daySessions),
      topTool: day.tools[0]?.name ?? '',
      tokens: input.hasAgentUsage
        ? (exactIntegerToSafeNumber(tokensExact) ?? Number(tokensExact))
        : null,
      estimatedCostUsd: input.hasAgentUsage
        ? round2(decimalToApproxNumber(tokenEntry?.cost ?? '0'))
        : null
    }
  })
}

export interface DashboardTimezoneResolutionForAnalytics {
  timeZone: string
  timezoneSource: DashboardTimezoneSource
}

export interface DashboardAnalyticsBundle {
  data: DashboardAnalyticsResponse
  sessions: NormalizedSession[]
  agentRows: DashboardAgentUsageRow[]
}

export async function loadDashboardAnalyticsBundle(
  supabase: SupabaseClient,
  userId: number,
  window: DashboardRangeWindow,
  timezoneResolution: DashboardTimezoneResolutionForAnalytics,
  nowMs: number = Date.now()
): Promise<DashboardAnalyticsBundle> {
  const timeZone = timezoneResolution.timeZone

  const [sessionsWindow, agentUsageResult, existenceResult] = await Promise.all([
    loadMergedSessionsWindow(
      supabase,
      userId,
      {
        timeZone,
        minLocalDate: window.prevStart,
        maxLocalDate: window.end,
        rawLowerMs: undefined,
        extraRawContextMs: 0
      },
      nowMs
    ),
    fetchAllEventPages<DashboardAgentUsageRow>(
      (from, to) =>
        supabase
          .from('agent_usage_daily')
          .select(AGENT_USAGE_SELECT)
          .eq('user_id', userId)
          .gte('date', window.prevStart)
          .lte('date', window.end)
          .order('date', { ascending: true })
          .order('client_id', { ascending: true })
          .range(from, to) as unknown as PromiseLike<{
          data: DashboardAgentUsageRow[] | null
          error: { message: string } | null
        }>,
      { pageSize: AGENT_USAGE_PAGE_SIZE, maxPages: MAX_AGENT_USAGE_PAGES }
    ),
    supabase
      .from('agent_usage_daily')
      .select('date')
      .eq('user_id', userId)
      .limit(1) as unknown as PromiseLike<{
      data: Array<{ date?: string | null }> | null
      error: { message: string } | null
    }>
  ])

  if (agentUsageResult.error) {
    throw new Error(`agent_usage_daily window read failed: ${agentUsageResult.error}`)
  }
  if (existenceResult.error) {
    throw new Error(`agent_usage_daily probe failed: ${existenceResult.error.message}`)
  }

  const { events, sessions, boundaryMs } = sessionsWindow

  const liveFromLocalDate =
    boundaryMs === null
      ? calendarDateInTimeZone(nowMs, timeZone)
      : calendarDateInTimeZone(boundaryMs, timeZone)
  const sessionsSource: SessionsSourceInfo = {
    rollupThrough: addCalendarDays(liveFromLocalDate, -1),
    liveFrom: liveFromLocalDate
  }

  const hasAgentUsage = (existenceResult.data ?? []).length > 0

  const data = computeDashboardAnalytics({
    window,
    events,
    sessions,
    sessionsSource,
    agentRows: agentUsageResult.rows,
    hasAgentUsage,
    timezone: timeZone,
    timezoneSource: timezoneResolution.timezoneSource
  })

  return {
    data,
    sessions,
    agentRows: agentUsageResult.rows
  }
}

export async function loadDashboardAnalytics(
  supabase: SupabaseClient,
  userId: number,
  window: DashboardRangeWindow,
  timezoneResolution: DashboardTimezoneResolutionForAnalytics,
  nowMs: number = Date.now()
): Promise<DashboardAnalyticsResponse> {
  const bundle = await loadDashboardAnalyticsBundle(
    supabase,
    userId,
    window,
    timezoneResolution,
    nowMs
  )
  return bundle.data
}
