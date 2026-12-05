import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { buildActivityGrid, flattenChronological } from '@/app/(app)/u/[username]/activityMatrix'
import { buildActivityPunchCard } from './activityHeatmap'
import { scoreFromEvents, type ScoreEventWithTimestamp } from './scoring'

const { identityColumnMock } = vi.hoisted(() => ({ identityColumnMock: vi.fn() }))

vi.mock('./eventsIdentity', () => ({
  getEventsIdentityColumn: identityColumnMock
}))

import { bucketDailyScores, fetchDailyActivity } from './activityServer'

// Pinned now = Thu 2026-12-03 10:00Z; the profile grid's last column runs
// Sun 2026-11-29 .. Sat 2026-12-05, so two cells are in the future.
const NOW = new Date('2026-12-03T10:00:00.000Z')

const heartbeat = (timestamp: string, activeMs: number): ScoreEventWithTimestamp => ({
  timestamp,
  active_ms: activeMs,
  total_ms: activeMs,
  visits: 0,
  domain: 'cursor.com'
})

const visit = (timestamp: string): ScoreEventWithTimestamp => ({
  timestamp,
  active_ms: 120_000,
  total_ms: 120_000,
  visits: 1,
  domain: 'claude.ai'
})

interface RecordedQuery {
  eq: Array<[string, unknown]>
  gte?: string
  lt?: string
  ranges: Array<[number, number]>
}

/** events_raw stand-in: applies the timestamp window and .range() paging
 *  the way PostgREST would, and records what was asked for. */
function eventsClient(rows: ScoreEventWithTimestamp[], error: string | null = null) {
  const queries: RecordedQuery[] = []
  const sorted = [...rows].sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)))
  const client = {
    from: (table: string) => {
      expect(table).toBe('events_raw')
      const query: RecordedQuery = { eq: [], ranges: [] }
      queries.push(query)
      /* eslint-disable @typescript-eslint/no-explicit-any */
      const builder: any = {
        select: () => builder,
        eq: (column: string, value: unknown) => {
          query.eq.push([column, value])
          return builder
        },
        gte: (_column: string, value: string) => {
          query.gte = value
          return builder
        },
        lt: (_column: string, value: string) => {
          query.lt = value
          return builder
        },
        order: () => builder,
        range: async (from: number, to: number) => {
          query.ranges.push([from, to])
          if (error) return { data: null, error: { message: error } }
          const inWindow = sorted.filter((row) => {
            const ts = Date.parse(String(row.timestamp))
            return ts >= Date.parse(query.gte!) && ts < Date.parse(query.lt!)
          })
          return { data: inWindow.slice(from, to + 1), error: null }
        }
      }
      /* eslint-enable @typescript-eslint/no-explicit-any */
      return builder
    }
  } as unknown as SupabaseClient
  return { client, queries }
}

beforeEach(() => {
  identityColumnMock.mockReset()
  identityColumnMock.mockResolvedValue('user_id')
})

describe('bucketDailyScores', () => {
  it('emits one zero-filled entry per UTC day, oldest first, ending today', () => {
    const days = bucketDailyScores([], 7, NOW)
    expect(days.map((d) => d.date)).toEqual([
      '2026-11-27',
      '2026-11-28',
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03'
    ])
    expect(days.every((d) => d.score === 0)).toBe(true)
  })

  it('scores each day as sessions, exactly like scoreFromEvents', () => {
    const events = [
      heartbeat('2026-12-02T09:00:00.000Z', 60_000),
      heartbeat('2026-12-02T09:01:00.000Z', 60_000),
      visit('2026-12-02T09:00:30.000Z')
    ]
    const [, today] = bucketDailyScores(events, 2, NOW)
    expect(today).toEqual({ date: '2026-12-03', score: 0 })
    expect(bucketDailyScores(events, 2, NOW)[0]).toEqual({
      date: '2026-12-02',
      score: scoreFromEvents(events)
    })
  })

  it('lights a visit-only day and leaves a sub-point heartbeat day dark', () => {
    const days = bucketDailyScores(
      [visit('2026-12-01T10:00:00.000Z'), heartbeat('2026-12-02T10:00:00.000Z', 400)],
      3,
      NOW
    )
    expect(days).toEqual([
      { date: '2026-12-01', score: 40 },
      { date: '2026-12-02', score: 0 },
      { date: '2026-12-03', score: 0 }
    ])
  })

  it('buckets by UTC date — 23:59Z and 00:01Z are different days', () => {
    const days = bucketDailyScores(
      [
        heartbeat('2026-12-01T23:59:00.000Z', 60_000),
        heartbeat('2026-12-02T00:01:00.000Z', 30_000)
      ],
      3,
      NOW
    )
    expect(days[0].score).toBeGreaterThan(days[1].score)
    expect(days[1].score).toBeGreaterThan(0)
  })

  it('ignores events outside the window and unparseable timestamps', () => {
    const days = bucketDailyScores(
      [
        heartbeat('2026-11-30T10:00:00.000Z', 60_000),
        heartbeat('2026-12-04T10:00:00.000Z', 60_000),
        heartbeat('not a date', 60_000)
      ],
      3,
      NOW
    )
    expect(days.every((d) => d.score === 0)).toBe(true)
  })
})

describe('fetchDailyActivity', () => {
  it('reads only the window for the given user and buckets it', async () => {
    const { client, queries } = eventsClient([
      heartbeat('2026-11-20T10:00:00.000Z', 60_000),
      heartbeat('2026-12-03T08:00:00.000Z', 60_000)
    ])
    const days = await fetchDailyActivity(client, 42, 3, NOW)

    expect(queries).toHaveLength(1)
    expect(queries[0].eq).toEqual([['user_id', 42]])
    expect(queries[0].gte).toBe('2026-12-01T00:00:00.000Z')
    expect(queries[0].lt).toBe('2026-12-04T00:00:00.000Z')
    expect(days?.map((d) => d.date)).toEqual(['2026-12-01', '2026-12-02', '2026-12-03'])
    expect(days?.[2].score).toBeGreaterThan(0)
  })

  it('pages past the PostgREST row cap', async () => {
    const rows = Array.from({ length: 1_500 }, (_, i) =>
      heartbeat(new Date(Date.parse('2026-12-02T00:00:00.000Z') + i * 5_000).toISOString(), 5_000)
    )
    const { client, queries } = eventsClient(rows)
    const days = await fetchDailyActivity(client, 42, 2, NOW)

    expect(queries.flatMap((q) => q.ranges)).toEqual([
      [0, 999],
      [1000, 1999]
    ])
    expect(days?.[0].score).toBe(scoreFromEvents(rows))
  })

  it('returns null when the events read fails', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { client } = eventsClient([], 'canceling statement due to statement timeout')
    expect(await fetchDailyActivity(client, 42, 3, NOW)).toBeNull()
    errorSpy.mockRestore()
  })

  it('reads an all-idle window when no events identity column exists', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    identityColumnMock.mockResolvedValue(null)
    const { client, queries } = eventsClient([heartbeat('2026-12-03T08:00:00.000Z', 60_000)])
    const days = await fetchDailyActivity(client, 42, 3, NOW)
    expect(queries).toHaveLength(0)
    expect(days).toEqual([
      { date: '2026-12-01', score: 0 },
      { date: '2026-12-02', score: 0 },
      { date: '2026-12-03', score: 0 }
    ])
    warnSpy.mockRestore()
  })
})

describe('dashboard and profile parity', () => {
  it('the profile grid lights exactly the days the dashboard punch card lights', async () => {
    const DAY_MS = 86_400_000
    const events: ScoreEventWithTimestamp[] = []
    for (let i = 0; i < 200; i++) {
      const day = new Date(Date.parse('2026-12-03T00:00:00.000Z') - i * DAY_MS)
      const at = (hour: number) => new Date(day.getTime() + hour * 3_600_000).toISOString()
      if (i % 3 === 0) events.push(heartbeat(at(9), 30_000 + i * 1_000))
      else if (i % 7 === 1) events.push(visit(at(14)))
      else if (i % 11 === 2) events.push(heartbeat(at(23.9), 400))
    }
    const { client } = eventsClient(events)

    // Dashboard: /api/user/activity?days=365 -> ActivityCard punch card.
    const dashboardActivity = await fetchDailyActivity(client, 7, 365, NOW)
    const dashboardLit = new Set(
      buildActivityPunchCard(dashboardActivity!, NOW)
        .months.flatMap((m) => m.cells)
        .filter((c) => !c.isFuture && c.score > 0)
        .map((c) => c.dateKey)
    )

    // Profile: loadPublicProfile's 91-day read -> RECORD pane grid.
    const profileActivity = await fetchDailyActivity(client, 7, 91, NOW)
    const grid = buildActivityGrid(
      profileActivity!.filter((d) => d.score > 0),
      NOW
    )
    const gridCells = flattenChronological(grid).filter((c) => !c.future)

    expect(gridCells.length).toBeGreaterThan(80)
    for (const cell of gridCells) {
      expect({ date: cell.date, lit: cell.level > 0 }).toEqual({
        date: cell.date,
        lit: dashboardLit.has(cell.date)
      })
    }
    expect(grid.activeDays).toBe(gridCells.filter((c) => dashboardLit.has(c.date)).length)
    expect(grid.activeDays).toBeGreaterThan(30)
  })
})
