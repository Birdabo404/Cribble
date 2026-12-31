import { AI_TOOL_META } from '@/lib/aiToolOrgs'
import { isProTier } from '@/lib/entitlements'
import {
  normalizeLegacyEventValues,
  sessionizeEvents,
  type ScoreEventWithTimestamp
} from '@/lib/scoring'
import {
  addExactDecimals,
  addExactIntegers,
  compareExactIntegers,
  decimalToApproxNumber,
  exactDecimal,
  exactInteger,
  tokenAgentLabel
} from '@/lib/tokenLeaderboard'
import { resolveToolName } from '@/lib/toolNames'
import {
  addCalendarDays,
  calendarDateInTimeZone,
  normalizeIanaTimeZone
} from '@/lib/timeZone'
import type {
  WrapData,
  WrapDay,
  WrapPersonaId,
  WrapTool
} from './types'

export type WrapRange = {
  kind: 'year' | 'season'
  label: string
  start: string
  end: string
}

export const WRAP_2026_RANGE: WrapRange = {
  kind: 'year',
  label: '2026',
  start: '2026-01-01',
  end: '2026-12-31'
}

export type WrapUserRow = {
  id: number
  twitter_username: string | null
  twitter_name: string | null
  twitter_profile_image: string | null
  subscription_tier: string | null
  status?: string | null
  metadata?: Record<string, unknown> | null
}

export type WrapEventRow = ScoreEventWithTimestamp & {
  id?: number | string | null
  timestamp?: string | null
  domain?: string | null
}

export type WrapAgentUsageRow = {
  date: string
  client_id?: string | null
  total_tokens: number | string | null
  cost_usd: number | string | null
  agents: string[] | null
  models: string[] | null
  timezone?: string | null
  ingested_at?: string | null
}

export function isValidWrapDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  if (year < 1 || year > 9999) return false
  const normalized = new Date(Date.UTC(year, month - 1, day))
  return (
    normalized.getUTCFullYear() === year &&
    normalized.getUTCMonth() === month - 1 &&
    normalized.getUTCDate() === day
  )
}

export function resolveWrapTimezone(rawTimezone: string | null | undefined): string {
  return normalizeIanaTimeZone(rawTimezone) ?? 'UTC'
}

export function buildWrapUser(user: WrapUserRow): WrapData['user'] {
  return {
    username: user.twitter_username || `User${user.id}`,
    displayName: user.twitter_name || null,
    avatarUrl: user.twitter_profile_image || null,
    isPro: isProTier(user.subscription_tier)
  }
}

/**
 * Keep events whose local calendar date (in `timezone`) falls inside the
 * inclusive [start, end] range, and precompute local date + timestamp so
 * callers do not re-run Intl formatting for each metric.
 */
export function filterEventsInLocalRange(
  events: WrapEventRow[],
  timezone: string,
  start: string,
  end: string
): Array<{ event: WrapEventRow; tsMs: number; localDate: string }> {
  const filtered: Array<{ event: WrapEventRow; tsMs: number; localDate: string }> = []
  for (const event of events) {
    const tsMs = Date.parse(String(event.timestamp || ''))
    if (!Number.isFinite(tsMs)) continue
    const localDate = calendarDateInTimeZone(tsMs, timezone)
    if (localDate < start || localDate > end) continue
    filtered.push({ event, tsMs, localDate })
  }
  return filtered
}

export function filterAgentRowsInRange(
  rows: WrapAgentUsageRow[],
  start: string,
  end: string
): WrapAgentUsageRow[] {
  return rows.filter(
    (row) =>
      isValidWrapDate(row.date) &&
      row.date >= start &&
      row.date <= end
  )
}

export function computeBrowserTotals(events: WrapEventRow[]): {
  activeMs: number
  sessions: number
  visits: number
} {
  const sessions = sessionizeEvents(events)
  let activeMs = 0
  let visits = 0
  for (const session of sessions) {
    activeMs += session.activeMs
    visits += session.visits
  }
  return { activeMs, sessions: sessions.length, visits }
}

export type DailyBuckets = {
  activeMsByDate: Map<string, number>
  tokensByDate: Map<string, string>
}

export function buildDailyBuckets(
  filteredEvents: Array<{ event: WrapEventRow; localDate: string }>,
  agentRows: WrapAgentUsageRow[]
): DailyBuckets {
  const activeMsByDate = new Map<string, number>()
  const tokensByDate = new Map<string, string>()

  for (const { event, localDate } of filteredEvents) {
    const { activeMs } = normalizeLegacyEventValues(event)
    activeMsByDate.set(localDate, (activeMsByDate.get(localDate) ?? 0) + activeMs)
  }

  for (const row of agentRows) {
    const next = addExactIntegers(tokensByDate.get(row.date) ?? '0', exactInteger(row.total_tokens))
    tokensByDate.set(row.date, next)
  }

  return { activeMsByDate, tokensByDate }
}

function tokensNonZero(tokensByDate: Map<string, string>, date: string): boolean {
  return (tokensByDate.get(date) ?? '0') !== '0'
}

export function computeDailyFill(input: {
  buckets: DailyBuckets
  start: string
  end: string
  timezone: string
  nowMs: number
}): { activeDays: number; trackedSince: string | null; daily: WrapDay[] } {
  const { activeMsByDate, tokensByDate } = input.buckets
  const candidateDates = new Set<string>([
    ...activeMsByDate.keys(),
    ...tokensByDate.keys()
  ])

  const activeDates: string[] = []
  for (const date of candidateDates) {
    if (date < input.start || date > input.end) continue
    const activeMs = activeMsByDate.get(date) ?? 0
    if (activeMs > 0 || tokensNonZero(tokensByDate, date)) {
      activeDates.push(date)
    }
  }
  activeDates.sort()

  const activeDays = activeDates.length
  const trackedSince = activeDates[0] ?? null
  if (trackedSince === null) {
    return { activeDays: 0, trackedSince: null, daily: [] }
  }

  const todayInTz = calendarDateInTimeZone(input.nowMs, input.timezone)
  let dailyEnd = todayInTz < input.end ? todayInTz : input.end
  if (trackedSince > dailyEnd) dailyEnd = trackedSince

  const daily: WrapDay[] = []
  let cursor = trackedSince
  while (cursor <= dailyEnd) {
    daily.push({
      date: cursor,
      activeMs: activeMsByDate.get(cursor) ?? 0,
      tokens: Number(tokensByDate.get(cursor) ?? '0')
    })
    cursor = addCalendarDays(cursor, 1)
  }

  return { activeDays, trackedSince, daily }
}

export function computeTopTools(events: WrapEventRow[]): WrapTool[] {
  const activeMsByTool = new Map<string, number>()
  for (const event of events) {
    const domain = event.domain
    if (typeof domain !== 'string' || !domain.trim()) continue
    const name = resolveToolName(domain)
    const { activeMs } = normalizeLegacyEventValues(event)
    activeMsByTool.set(name, (activeMsByTool.get(name) ?? 0) + activeMs)
  }

  const ranked = [...activeMsByTool.entries()]
    .filter(([, activeMs]) => activeMs > 0)
    .map(([name, activeMs]) => ({ name, activeMs }))
    .sort((a, b) => b.activeMs - a.activeMs || a.name.localeCompare(b.name))

  const totalToolActiveMs = ranked.reduce((sum, tool) => sum + tool.activeMs, 0)
  return ranked.slice(0, 5).map((tool) => ({
    name: tool.name,
    company: AI_TOOL_META[tool.name]?.org ?? null,
    activeMs: tool.activeMs,
    share:
      totalToolActiveMs > 0
        ? Math.round((tool.activeMs / totalToolActiveMs) * 10000) / 10000
        : 0
  }))
}

export function computeBusiestDay(daily: WrapDay[]): WrapDay | null {
  let best: WrapDay | null = null
  for (const day of daily) {
    if (
      !best ||
      day.activeMs > best.activeMs ||
      (day.activeMs === best.activeMs && day.tokens > best.tokens) ||
      (day.activeMs === best.activeMs &&
        day.tokens === best.tokens &&
        day.date < best.date)
    ) {
      best = day
    }
  }
  return best
    ? { date: best.date, activeMs: best.activeMs, tokens: best.tokens }
    : null
}

export function computeLongestStreak(
  daily: WrapDay[]
): { days: number; start: string; end: string } | null {
  let best: { days: number; start: string; end: string } | null = null
  let runStart: string | null = null
  let runEnd: string | null = null
  let runDays = 0

  const flush = () => {
    if (runStart !== null && runEnd !== null && runDays > 0) {
      if (
        !best ||
        runDays > best.days ||
        (runDays === best.days && runEnd > best.end)
      ) {
        best = { days: runDays, start: runStart, end: runEnd }
      }
    }
    runStart = null
    runEnd = null
    runDays = 0
  }

  for (const day of daily) {
    if (day.activeMs <= 0 && day.tokens <= 0) {
      flush()
      continue
    }
    const contiguous = runEnd !== null && addCalendarDays(runEnd, 1) === day.date
    if (!contiguous) flush()
    if (runStart === null) runStart = day.date
    runEnd = day.date
    runDays += 1
  }
  flush()

  return best
}

export function computePeakHour(events: WrapEventRow[], timezone: string): number | null {
  if (events.length === 0) return null

  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hour: '2-digit',
    hourCycle: 'h23'
  })
  const activeByHour = new Array<number>(24).fill(0)
  const visitsByHour = new Array<number>(24).fill(0)

  for (const event of events) {
    const tsMs = Date.parse(String(event.timestamp || ''))
    if (!Number.isFinite(tsMs)) continue
    const rawHour = Number(formatter.format(new Date(tsMs)))
    const hour = rawHour === 24 ? 0 : rawHour
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) continue
    const normalized = normalizeLegacyEventValues(event)
    activeByHour[hour] += normalized.activeMs
    visitsByHour[hour] += normalized.visits
  }

  const totalVerifiedActive = activeByHour.reduce((sum, value) => sum + value, 0)
  const totals = totalVerifiedActive > 0 ? activeByHour : visitsByHour

  let bestHour = 0
  for (let hour = 1; hour < 24; hour += 1) {
    if (totals[hour] > totals[bestHour]) bestHour = hour
  }
  return bestHour
}

function cleanModelLabel(value: unknown): string | null {
  if (typeof value !== 'string') return null
  // eslint-disable-next-line no-control-regex
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, '').trim()
  if (!cleaned) return null
  return [...cleaned].slice(0, 80).join('')
}

function cleanRowModels(models: unknown): string[] {
  if (!Array.isArray(models)) return []
  const byLower = new Map<string, string>()
  for (const item of models) {
    const cleaned = cleanModelLabel(item)
    if (!cleaned) continue
    const key = cleaned.toLowerCase()
    if (!byLower.has(key)) byLower.set(key, cleaned)
  }
  return [...byLower.values()]
}

function cleanRowAgents(agents: unknown): string[] {
  if (!Array.isArray(agents)) return []
  const labels = new Set<string>()
  for (const item of agents) {
    if (typeof item !== 'string') continue
    const label = tokenAgentLabel(item)
    if (label) labels.add(label)
  }
  return [...labels]
}

type LabelAggregate = {
  name: string
  dates: Set<string>
  tokens: string
}

function addLabelRow(
  map: Map<string, LabelAggregate>,
  name: string,
  date: string,
  rowTokens: string
): void {
  let entry = map.get(name)
  if (!entry) {
    entry = { name, dates: new Set<string>(), tokens: '0' }
    map.set(name, entry)
  }
  entry.dates.add(date)
  entry.tokens = addExactIntegers(entry.tokens, rowTokens)
}

function topLabelName(map: Map<string, LabelAggregate>): string | null {
  const top = [...map.values()].sort(
    (a, b) =>
      b.dates.size - a.dates.size ||
      compareExactIntegers(b.tokens, a.tokens) ||
      a.name.localeCompare(b.name)
  )[0]
  return top ? top.name : null
}

export function computeTokensSummary(
  agentRows: WrapAgentUsageRow[]
): WrapData['tokens'] {
  if (agentRows.length === 0) return null

  let totalExact = '0'
  let costExact = '0'
  const models = new Map<string, LabelAggregate>()
  const agents = new Map<string, LabelAggregate>()

  for (const row of agentRows) {
    const rowTokens = exactInteger(row.total_tokens)
    totalExact = addExactIntegers(totalExact, rowTokens)
    costExact = addExactDecimals(costExact, exactDecimal(row.cost_usd))

    for (const model of cleanRowModels(row.models)) {
      addLabelRow(models, model, row.date, rowTokens)
    }
    for (const agent of cleanRowAgents(row.agents)) {
      addLabelRow(agents, agent, row.date, rowTokens)
    }
  }

  const approxCost = decimalToApproxNumber(costExact)
  const costUsd = approxCost > 0 ? Math.round(approxCost * 100) / 100 : null

  return {
    total: Number(totalExact),
    costUsd,
    topModel: topLabelName(models),
    topAgent: topLabelName(agents)
  }
}

export function computeRank(input: {
  kind: WrapRange['kind']
  start: string
  end: string
  empty: boolean
  position: number | null
  outOf: number | null
}): WrapData['rank'] {
  if (
    input.empty ||
    input.kind !== 'year' ||
    input.start !== '2026-01-01' ||
    input.end !== '2026-12-31'
  ) {
    return null
  }

  const position = input.position
  const outOf = input.outOf
  if (
    position === null ||
    outOf === null ||
    !Number.isFinite(position) ||
    !Number.isFinite(outOf) ||
    position <= 0 ||
    outOf <= 0 ||
    position > outOf
  ) {
    return null
  }

  const percentile = Math.max(
    1,
    Math.min(100, Math.round(((outOf - position + 1) / outOf) * 100))
  )
  return { position, outOf, percentile }
}

/**
 * Persona rules, evaluated in strict priority order (first match wins):
 *   0. empty === true -> null
 *   1. totals.activeDays < 7 -> 'newcomer'
 *   2. tokens !== null && tokens.total >= 50_000_000 -> 'token-burner'
 *   3. peakHour !== null && (peakHour >= 22 || peakHour <= 3) -> 'night-owl'
 *   4. peakHour !== null && peakHour >= 5 && peakHour <= 9 -> 'early-bird'
 *   5. totals.sessions > 0 && (totals.activeMs / totals.sessions) >= 20 * 60_000 -> 'marathoner'
 *   6. totals.sessions >= 10 && (totals.activeMs / totals.sessions) <= 5 * 60_000 -> 'sprinter'
 *   7. topTools.length > 0 && topTools[0].share >= 0.7 -> 'loyalist'
 *   8. otherwise -> 'explorer'
 */
export function computePersona(input: {
  empty: boolean
  totals: { activeMs: number; activeDays: number; sessions: number }
  tokens: WrapData['tokens']
  peakHour: number | null
  topTools: WrapTool[]
}): WrapPersonaId | null {
  const { totals, tokens, peakHour, topTools } = input
  if (input.empty) return null
  if (totals.activeDays < 7) return 'newcomer'
  if (tokens !== null && tokens.total >= 50_000_000) return 'token-burner'
  if (peakHour !== null && (peakHour >= 22 || peakHour <= 3)) return 'night-owl'
  if (peakHour !== null && peakHour >= 5 && peakHour <= 9) return 'early-bird'
  if (totals.sessions > 0 && totals.activeMs / totals.sessions >= 20 * 60_000) {
    return 'marathoner'
  }
  if (totals.sessions >= 10 && totals.activeMs / totals.sessions <= 5 * 60_000) {
    return 'sprinter'
  }
  if (topTools.length > 0 && topTools[0].share >= 0.7) return 'loyalist'
  return 'explorer'
}
