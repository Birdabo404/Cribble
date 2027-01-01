import { describe, expect, it } from 'vitest'
import { calendarDateInTimeZone } from '@/lib/timeZone'
import {
  hourInTimeZone,
  localDateEndExclusiveUtcMs,
  localDateStartUtcMs,
  resolveDashboardTimeZone,
  resolveDashboardTimeZoneFromDb,
  weekdayIndexForLocalDate,
  weekdayIndexInTimeZone
} from './timezone'

describe('dashboard timezone resolution', () => {
  it('buckets the spec boundary event into Manila vs UTC calendar days', () => {
    const ts = Date.parse('2026-12-31T17:30:00Z')
    expect(calendarDateInTimeZone(ts, 'Asia/Manila')).toBe('2027-01-01')
    expect(calendarDateInTimeZone(ts, 'UTC')).toBe('2026-12-31')
    expect(hourInTimeZone(ts, 'Asia/Manila')).toBe(1)
    expect(hourInTimeZone(ts, 'UTC')).toBe(17)
    // 2027-01-01 is a Friday (weekday index 4 with Monday = 0).
    expect(weekdayIndexInTimeZone(ts, 'Asia/Manila')).toBe(4)
    expect(weekdayIndexInTimeZone(ts, 'UTC')).toBe(3)
  })

  it('resolves query param before device before agent before UTC', () => {
    expect(
      resolveDashboardTimeZone({
        queryTimezone: 'Asia/Manila',
        deviceTimezone: 'America/New_York',
        agentTimezone: 'Europe/London'
      })
    ).toEqual({ timeZone: 'Asia/Manila', timezoneSource: 'query' })

    expect(
      resolveDashboardTimeZone({
        queryTimezone: 'UTC',
        deviceTimezone: 'America/New_York',
        agentTimezone: 'Europe/London'
      })
    ).toEqual({ timeZone: 'UTC', timezoneSource: 'query' })

    expect(
      resolveDashboardTimeZone({
        queryTimezone: null,
        deviceTimezone: 'America/New_York',
        agentTimezone: 'Europe/London'
      })
    ).toEqual({ timeZone: 'America/New_York', timezoneSource: 'device' })

    expect(
      resolveDashboardTimeZone({
        queryTimezone: null,
        deviceTimezone: null,
        agentTimezone: 'Asia/Tokyo'
      })
    ).toEqual({ timeZone: 'Asia/Tokyo', timezoneSource: 'agent' })

    expect(resolveDashboardTimeZone({})).toEqual({
      timeZone: 'UTC',
      timezoneSource: 'default'
    })
  })

  it('falls back past invalid timezones at every source to UTC', () => {
    expect(
      resolveDashboardTimeZone({
        queryTimezone: 'Not/AZone',
        deviceTimezone: 'Europe/Berlin',
        agentTimezone: 'Asia/Singapore'
      })
    ).toEqual({ timeZone: 'Europe/Berlin', timezoneSource: 'device' })

    expect(
      resolveDashboardTimeZone({
        queryTimezone: 'Invalid/Zone',
        deviceTimezone: 'Also/Invalid',
        agentTimezone: 'Asia/Manila'
      })
    ).toEqual({ timeZone: 'Asia/Manila', timezoneSource: 'agent' })

    expect(
      resolveDashboardTimeZone({
        queryTimezone: 'Asia/Invalid',
        deviceTimezone: ' ',
        agentTimezone: '+08:00'
      })
    ).toEqual({ timeZone: 'UTC', timezoneSource: 'default' })
  })

  it('buckets an analytics day and hour in local time using an event at the boundary', async () => {
    const base = Date.parse('2027-01-03T00:00:00Z')
    // Window containing 2026-12-31, 2027-01-01 with 7 days.
    const { getDashboardRangeWindow } = await import('./range')
    const { computeDashboardAnalytics } = await import('./analytics')
    const window = getDashboardRangeWindow({
      rangeKey: '7d',
      timeZone: 'UTC',
      nowMs: base
    })

    const ev = {
      timestamp: '2026-12-31T17:30:00Z',
      domain: 'grok.com',
      active_ms: 300_000,
      total_ms: 300_000,
      visits: 0
    }

    const utcResult = computeDashboardAnalytics({
      window,
      timezone: 'UTC',
      timezoneSource: 'query',
      events: [ev],
      sessions: [],
      sessionsSource: { rollupThrough: '2026-12-31', liveFrom: '2027-01-01' },
      agentRows: [],
      hasAgentUsage: false
    })
    expect(utcResult.daily.find((d) => d.date === '2026-12-31')?.activeMs).toBe(300_000)
    expect(utcResult.daily.find((d) => d.date === '2027-01-01')?.activeMs).toBe(0)
    expect(utcResult.patterns.hours[17].activeMs).toBe(300_000)

    const manilaWindow = getDashboardRangeWindow({
      rangeKey: '7d',
      timeZone: 'Asia/Manila',
      nowMs: base
    })
    const manilaResult = computeDashboardAnalytics({
      window: manilaWindow,
      timezone: 'Asia/Manila',
      timezoneSource: 'query',
      events: [ev],
      sessions: [],
      sessionsSource: { rollupThrough: '2026-12-31', liveFrom: '2027-01-01' },
      agentRows: [],
      hasAgentUsage: false
    })
    const manilaDay = manilaResult.daily.find((d) => d.date === '2027-01-01')
    expect(manilaDay?.activeMs).toBe(300_000)
    expect(manilaResult.daily.find((d) => d.date === '2026-12-31')?.activeMs).toBe(0)
    expect(manilaResult.patterns.hours[1].activeMs).toBe(300_000)
    expect(manilaResult.patterns.weekdays[4].activeMs).toBe(300_000)
  })

  it('computes local midnight instants accurately across DST and timezone offsets', () => {
    expect(localDateStartUtcMs('2027-01-01', 'Asia/Manila')).toBe(
      Date.parse('2026-12-31T16:00:00Z')
    )
    expect(localDateStartUtcMs('2027-03-14', 'America/New_York')).toBe(
      Date.parse('2027-03-14T05:00:00Z')
    )
    const next = localDateStartUtcMs('2027-03-15', 'America/New_York')
    expect(next - localDateStartUtcMs('2027-01-01', 'America/New_York')).toBeGreaterThan(0)
    // Spring forward into 2027-03-14: that local day is 23 hours long.
    expect(next - localDateStartUtcMs('2027-03-14', 'America/New_York')).toBe(
      23 * 3_600_000
    )
    expect(localDateEndExclusiveUtcMs('2027-03-14', 'America/New_York')).toBe(next)
    expect(weekdayIndexForLocalDate('2027-01-01')).toBe(4)
    expect(weekdayIndexForLocalDate('2027-01-04')).toBe(0)
  })

  it('resolves timezone from DB device and agent rows respecting priority', async () => {
    const supabase = {
      from(table: string) {
        const rows =
          table === 'user_devices'
            ? [
                {
                  device_uuid: 'd1',
                  timezone: 'America/Chicago',
                  last_sync_at: '2027-01-01T00:00:00Z',
                  is_active: true
                }
              ]
            : [
                {
                  date: '2026-12-30',
                  timezone: 'Asia/Bangkok',
                  ingested_at: '2026-12-31T00:00:00Z'
                }
              ]
        const builder: Record<string, unknown> = {
          select: () => builder,
          eq: () => builder,
          not: () => builder,
          order: () => builder,
          limit: () => builder,
          maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
          then: (resolve: (v: unknown) => unknown) =>
            Promise.resolve({ data: rows, error: null }).then(resolve)
        }
        return builder
      }
    } as never

    await expect(
      resolveDashboardTimeZoneFromDb(supabase, 7, 'Asia/Manila')
    ).resolves.toEqual({ timeZone: 'Asia/Manila', timezoneSource: 'query' })

    await expect(
      resolveDashboardTimeZoneFromDb(supabase, 7, null)
    ).resolves.toEqual({ timeZone: 'America/Chicago', timezoneSource: 'device' })
  })
})
