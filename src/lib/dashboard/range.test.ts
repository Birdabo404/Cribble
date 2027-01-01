import { describe, expect, it } from 'vitest'
import { addCalendarDays, calendarDaysBetween } from '@/lib/timeZone'
import {
  DEFAULT_DASHBOARD_RANGE_KEY,
  DASHBOARD_RANGE_DAYS,
  getDashboardRangeWindow,
  parseDashboardRangeKey,
  toRangeResponsePart
} from './range'

describe('dashboard range windows', () => {
  it('defaults to 30d and rejects invalid range keys', () => {
    expect(DEFAULT_DASHBOARD_RANGE_KEY).toBe('30d')
    expect(parseDashboardRangeKey(undefined)).toEqual({ ok: true, key: '30d' })
    expect(parseDashboardRangeKey(null)).toEqual({ ok: true, key: '30d' })
    for (const key of ['7d', '30d', '90d', '12m']) {
      expect(parseDashboardRangeKey(key)).toEqual({ ok: true, key })
    }
    for (const bad of ['', '28d', '365d', '1y', 'month', '30D', 'ALL', '7d;drop']) {
      expect(parseDashboardRangeKey(bad).ok).toBe(false)
    }
  })

  it('computes current and previous windows across month and year boundaries', () => {
    // Year boundary: noon UTC on Jan 1.
    const now = Date.parse('2027-01-01T12:00:00Z')
    for (const key of ['7d', '30d', '90d', '12m'] as const) {
      const w = getDashboardRangeWindow({ rangeKey: key, timeZone: 'UTC', nowMs: now })
      expect(w.key).toBe(key)
      expect(w.days).toBe(DASHBOARD_RANGE_DAYS[key])
      expect(w.end).toBe('2027-01-01')
      expect(w.start).toBe(addCalendarDays('2027-01-01', -(w.days - 1)))
      expect(w.prevEnd).toBe(addCalendarDays(w.start, -1))
      expect(w.prevStart).toBe(addCalendarDays(w.prevEnd, -(w.days - 1)))
      expect(calendarDaysBetween(w.start, w.end)).toBe(w.days - 1)
      expect(calendarDaysBetween(w.prevStart, w.prevEnd)).toBe(w.days - 1)
    }

    const example = toRangeResponsePart(
      getDashboardRangeWindow({ rangeKey: '30d', timeZone: 'UTC', nowMs: now })
    )
    expect(example).toEqual({
      key: '30d',
      days: 30,
      start: '2026-12-03',
      end: '2027-01-01',
      prevStart: '2026-11-03',
      prevEnd: '2026-12-02'
    })

    const week = getDashboardRangeWindow({ rangeKey: '7d', timeZone: 'UTC', nowMs: now })
    expect(week.start).toBe('2026-12-26')
    expect(week.prevStart).toBe('2026-12-19')
    expect(week.prevEnd).toBe('2026-12-25')

    const year = getDashboardRangeWindow({ rangeKey: '12m', timeZone: 'UTC', nowMs: now })
    expect(year.days).toBe(365)
    expect(year.start).toBe('2026-01-02')
    expect(year.prevEnd).toBe('2026-01-01')
    expect(year.prevStart).toBe('2025-01-02')
  })

  it('handles leap years and month boundaries cleanly', () => {
    const leapNow = Date.parse('2028-03-01T15:00:00Z')
    const w7 = getDashboardRangeWindow({ rangeKey: '7d', timeZone: 'UTC', nowMs: leapNow })
    expect(w7.start).toBe('2028-02-24')
    expect(w7.prevEnd).toBe('2028-02-23')
    expect(w7.prevStart).toBe('2028-02-17')

    const marchMonthEnd = Date.parse('2027-03-31T00:00:00Z')
    const marchW = getDashboardRangeWindow({
      rangeKey: '30d',
      timeZone: 'UTC',
      nowMs: marchMonthEnd
    })
    expect(marchW.start).toBe('2027-03-02')
    expect(marchW.prevEnd).toBe('2027-03-01')
    expect(marchW.prevStart).toBe('2027-01-31')
  })

  it('uses local today rather than UTC today for start and end dates', () => {
    const instant = Date.parse('2026-12-31T17:30:00Z')
    const manila = getDashboardRangeWindow({ rangeKey: '7d', timeZone: 'Asia/Manila', nowMs: instant })
    expect(manila.timeZone).toBe('Asia/Manila')
    expect(manila.end).toBe('2027-01-01')
    expect(manila.start).toBe('2026-12-26')

    const tokyo = getDashboardRangeWindow({ rangeKey: '7d', timeZone: 'Asia/Tokyo', nowMs: Date.parse('2027-01-01T16:00:00Z') })
    expect(tokyo.end).toBe('2027-01-02')
    expect(tokyo.start).toBe('2026-12-27')
  })
})
