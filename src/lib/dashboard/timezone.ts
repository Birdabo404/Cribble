import type { SupabaseClient } from '@supabase/supabase-js'
import { resolveWrapTimezone } from '@/lib/wrapped/aggregate'
import { addCalendarDays, calendarDateInTimeZone, normalizeIanaTimeZone } from '@/lib/timeZone'

export type DashboardTimezoneSource = 'query' | 'device' | 'agent' | 'default'

export interface DashboardTimeZoneResolution {
  timeZone: string
  timezoneSource: DashboardTimezoneSource
}

export function resolveDashboardTimeZone(input: {
  queryTimezone?: string | null
  deviceTimezone?: string | null
  agentTimezone?: string | null
}): DashboardTimeZoneResolution {
  const candidates: Array<{
    value: string | null | undefined
    source: DashboardTimezoneSource
  }> = [
    { value: input.queryTimezone, source: 'query' },
    { value: input.deviceTimezone, source: 'device' },
    { value: input.agentTimezone, source: 'agent' }
  ]

  for (const candidate of candidates) {
    if (typeof candidate.value !== 'string') continue
    const timeZone = normalizeIanaTimeZone(candidate.value)
    if (timeZone) {
      return { timeZone, timezoneSource: candidate.source }
    }
  }

  return { timeZone: resolveWrapTimezone(null), timezoneSource: 'default' }
}

const USER_DEVICE_TIMEZONE_SELECT = 'device_uuid, timezone, last_sync_at, is_active'
const AGENT_TIMEZONE_SELECT = 'timezone, date, ingested_at'

interface DeviceTimeZoneRow {
  device_uuid: string | null
  timezone: string | null
  last_sync_at: string | null
  is_active: boolean | null
}

/** Prefer the user's active device with the most recent sync when several
 * active rows exist, otherwise keep the most recently synced device. */
function firstValidTimezone(rows: DeviceTimeZoneRow[]): string | null {
  const sorted = [...rows].sort((a, b) => {
    const aActive = a.is_active === true ? 1 : 0
    const bActive = b.is_active === true ? 1 : 0
    if (aActive !== bActive) return bActive - aActive
    const aSync = a.last_sync_at ? Date.parse(a.last_sync_at) : 0
    const bSync = b.last_sync_at ? Date.parse(b.last_sync_at) : 0
    return (Number.isFinite(bSync) ? bSync : 0) - (Number.isFinite(aSync) ? aSync : 0)
  })
  for (const row of sorted) {
    const zone = normalizeIanaTimeZone(row.timezone)
    if (zone) return zone
  }
  return null
}

export async function resolveDashboardTimeZoneFromDb(
  supabase: SupabaseClient,
  userId: number,
  queryTimezone: string | null | undefined
): Promise<DashboardTimeZoneResolution> {
  let deviceTimezone: string | null = null
  let agentTimezone: string | null = null

  const queryZone = typeof queryTimezone === 'string' ? normalizeIanaTimeZone(queryTimezone) : null

  if (!queryZone) {
    type DeviceResult = PromiseLike<{
      data: DeviceTimeZoneRow[] | null
      error: { message: string } | null
    }>
    type AgentResult = PromiseLike<{
      data: Array<{ timezone: string | null }> | null
      error: { message: string } | null
    }>

    const [deviceResult, agentResult] = await Promise.all([
      supabase
        .from('user_devices')
        .select(USER_DEVICE_TIMEZONE_SELECT)
        .eq('user_id', userId)
        .eq('is_active', true)
        .order('last_sync_at', { ascending: false })
        .limit(10) as unknown as DeviceResult,
      supabase
        .from('agent_usage_daily')
        .select(AGENT_TIMEZONE_SELECT)
        .eq('user_id', userId)
        .not('timezone', 'is', null)
        .order('ingested_at', { ascending: false })
        .limit(5) as unknown as AgentResult
    ])

    if (deviceResult.error) {
      console.warn('[DashboardTimezone] Device timezone read failed:', deviceResult.error.message)
    } else {
      deviceTimezone = firstValidTimezone(deviceResult.data ?? [])
    }

    if (agentResult.error) {
      console.warn('[DashboardTimezone] Agent timezone read failed:', agentResult.error.message)
    } else {
      for (const row of agentResult.data ?? []) {
        const zone = normalizeIanaTimeZone(row.timezone)
        if (zone) {
          agentTimezone = zone
          break
        }
      }
    }
  }

  return resolveDashboardTimeZone({
    queryTimezone: queryZone,
    deviceTimezone,
    agentTimezone
  })
}

const DATE_TIME_FORMATTERS = new Map<string, Intl.DateTimeFormat>()
const HOUR_FORMATTERS = new Map<string, Intl.DateTimeFormat>()

function wallPartsFormatter(timeZone: string): Intl.DateTimeFormat {
  const existing = DATE_TIME_FORMATTERS.get(timeZone)
  if (existing) return existing
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  })
  DATE_TIME_FORMATTERS.set(timeZone, formatter)
  return formatter
}

function hourFormatter(timeZone: string): Intl.DateTimeFormat {
  const existing = HOUR_FORMATTERS.get(timeZone)
  if (existing) return existing
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    hourCycle: 'h23'
  })
  HOUR_FORMATTERS.set(timeZone, formatter)
  return formatter
}

function timeZoneOffsetMs(ms: number, timeZone: string): number {
  const parts = wallPartsFormatter(timeZone).formatToParts(new Date(ms))
  const values: Record<string, number> = {}
  for (const part of parts) {
    if (part.type !== 'literal') values[part.type] = Number(part.value)
  }
  const hour = values.hour === 24 ? 0 : values.hour
  const wallAsUtc = Date.UTC(
    values.year,
    values.month - 1,
    values.day,
    hour,
    values.minute,
    values.second
  )
  return wallAsUtc - Math.floor(ms / 1_000) * 1_000
}

/** UTC timestamp of local midnight at the start of a YYYY-MM-DD calendar date. */
export function localDateStartUtcMs(dateKey: string, timeZone: string): number {
  const [year, month, day] = dateKey.split('-').map(Number)
  const naiveUtc = Date.UTC(year, month - 1, day)
  let candidate = naiveUtc
  for (let i = 0; i < 5; i += 1) {
    const next = naiveUtc - timeZoneOffsetMs(candidate, timeZone)
    if (next === candidate) break
    candidate = next
  }

  // Rare IANA rules skip midnight entirely (for example Apia in 2011). In that
  // case start at the first representable instant of that local date.
  let guard = 0
  while (calendarDateInTimeZone(candidate, timeZone) < dateKey && guard < 1_440) {
    candidate += 60_000
    guard += 1
  }
  return Math.floor(candidate / 60_000) * 60_000
}

export function localDateEndExclusiveUtcMs(dateKey: string, timeZone: string): number {
  return localDateStartUtcMs(addCalendarDays(dateKey, 1), timeZone)
}

export function hourInTimeZone(ms: number, timeZone: string): number {
  const hour = Number(hourFormatter(timeZone).format(new Date(ms)))
  if (!Number.isFinite(hour)) return 0
  const wrapped = hour === 24 ? 0 : hour
  return Math.min(23, Math.max(0, Math.trunc(wrapped)))
}

/** 0 = Monday through 6 = Sunday for a YYYY-MM-DD local calendar date. */
export function weekdayIndexForLocalDate(dateKey: string): number {
  const [year, month, day] = dateKey.split('-').map(Number)
  const sundayZero = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  return (sundayZero + 6) % 7
}

export function weekdayIndexInTimeZone(ms: number, timeZone: string): number {
  return weekdayIndexForLocalDate(calendarDateInTimeZone(ms, timeZone))
}
