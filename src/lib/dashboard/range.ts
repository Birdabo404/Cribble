import {
  addCalendarDays,
  calendarDateInTimeZone,
  calendarDaysBetween,
  normalizeIanaTimeZone
} from '@/lib/timeZone'

export const DASHBOARD_RANGE_DAYS = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
  '12m': 365
} as const

export type DashboardRangeKey = keyof typeof DASHBOARD_RANGE_DAYS

export const DASHBOARD_RANGE_KEYS = ['7d', '30d', '90d', '12m'] as const satisfies readonly DashboardRangeKey[]

export const DEFAULT_DASHBOARD_RANGE_KEY: DashboardRangeKey = '30d'

export const DASHBOARD_DEFAULT_TIME_ZONE = 'UTC'

export type ParseDashboardRangeResult =
  | { ok: true; key: DashboardRangeKey }
  | { ok: false; error: string }

export function isDashboardRangeKey(value: string): value is DashboardRangeKey {
  return Object.prototype.hasOwnProperty.call(DASHBOARD_RANGE_DAYS, value)
}

export function parseDashboardRangeKey(raw: string | null | undefined): ParseDashboardRangeResult {
  if (raw === null || raw === undefined) {
    return { ok: true, key: DEFAULT_DASHBOARD_RANGE_KEY }
  }
  if (!isDashboardRangeKey(raw)) {
    return {
      ok: false,
      error: 'Invalid range. Expected one of 7d, 30d, 90d, 12m.'
    }
  }
  return { ok: true, key: raw }
}

export interface DashboardRangeWindow {
  key: DashboardRangeKey
  days: number
  start: string
  end: string
  prevStart: string
  prevEnd: string
  timeZone: string
}

export type DashboardRangeResponsePart = Omit<DashboardRangeWindow, 'timeZone'>

export function toRangeResponsePart(window: DashboardRangeWindow): DashboardRangeResponsePart {
  return {
    key: window.key,
    days: window.days,
    start: window.start,
    end: window.end,
    prevStart: window.prevStart,
    prevEnd: window.prevEnd
  }
}

export function getDashboardRangeWindow(input: {
  rangeKey?: DashboardRangeKey
  range?: DashboardRangeKey
  timeZone: string
  nowMs?: number
}): DashboardRangeWindow {
  const key = input.rangeKey ?? input.range ?? DEFAULT_DASHBOARD_RANGE_KEY
  const days = DASHBOARD_RANGE_DAYS[key]
  const timeZone = normalizeIanaTimeZone(input.timeZone) ?? DASHBOARD_DEFAULT_TIME_ZONE
  const nowMs = input.nowMs ?? Date.now()

  const end = calendarDateInTimeZone(nowMs, timeZone)
  const start = addCalendarDays(end, -(days - 1))
  const prevEnd = addCalendarDays(start, -1)
  const prevStart = addCalendarDays(prevEnd, -(days - 1))

  if (calendarDaysBetween(prevStart, end) !== days * 2 - 1) {
    throw new Error('Dashboard range window arithmetic failed')
  }

  return {
    key,
    days,
    start,
    end,
    prevStart,
    prevEnd,
    timeZone
  }
}
