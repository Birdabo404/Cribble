import { describe, expect, it } from 'vitest'
import { sessionsToUsageRows } from '@/lib/insightsRollup'
import { sessionizeEvents, type ScoreEventWithTimestamp } from '@/lib/scoring'

import {
  computeRollupCoverageBoundary,
  mergeDashboardSessions,
  type NormalizedSession,
  type StoredUsageSessionRow
} from './sessions'

function ev(timestampMs: number, activeMs = 5_000, domain = 'grok.com', visits = 0): ScoreEventWithTimestamp {
  return {
    id: Math.round(timestampMs / 1000),
    timestamp: new Date(timestampMs).toISOString(),
    domain,
    active_ms: activeMs,
    total_ms: activeMs,
    visits
  }
}

function storedRowFor(events: ScoreEventWithTimestamp[]): StoredUsageSessionRow {
  const sessions = sessionizeEvents(events)
  const rows = sessionsToUsageRows(7, sessions)
  return rows[0] as StoredUsageSessionRow
}

describe('sessions merge', () => {
  const nowMs = Date.parse('2027-01-03T06:00:00Z')
  const boundaryMs = Date.parse('2027-01-02T00:00:00.000Z')

  it('computes a coverage boundary capped at the previous UTC day and null when empty', () => {
    // Latest usage_sessions row starts on Dec 30 UTC -> boundary Dec 31 00:00 UTC.
    expect(
      computeRollupCoverageBoundary({
        latestStartedAt: '2026-12-30T14:00:00Z',
        nowMs: Date.parse('2027-01-01T02:00:00Z')
      })
    ).toBe(Date.parse('2026-12-31T00:00:00Z'))

    // Even if rows exist for Dec 31, boundary cannot pass start of previous UTC day when today is Jan 1... test Jan 2:
    expect(
      computeRollupCoverageBoundary({
        latestStartedAt: '2027-01-01T02:00:00Z',
        nowMs: Date.parse('2027-01-02T00:10:00Z')
      })
    ).toBeLessThanOrEqual(Date.parse('2027-01-01T00:00:00Z'))

    expect(computeRollupCoverageBoundary({ latestStartedAt: null, nowMs })).toBeNull()

    // Empty usage_sessions: everything is live even if raw rows contain old data
    const oldEv = ev(Date.parse('2026-11-01T10:00:00Z'))
    const liveOnly = mergeDashboardSessions({
      stored: [],
      liveEvents: [oldEv],
      boundaryMs: null,
      timeZone: 'UTC'
    })
    expect(liveOnly).toHaveLength(1)
    expect(liveOnly[0].source).toBe('live')
  })

  it('uses rollup sessions for covered days and live sessions for uncovered days', () => {
    const oldStart = Date.parse('2026-12-20T10:00:00Z')
    const oldEvents = [
      ev(oldStart, 60_000, 'claude.ai'),
      ev(oldStart + 60_000, 60_000, 'claude.ai')
    ]
    const oldStored = storedRowFor(oldEvents)
    const recentStart = Date.parse('2027-01-03T01:00:00Z')
    const recentEvents = [
      ev(recentStart, 30_000, 'grok.com'),
      ev(recentStart + 60_000, 30_000, 'grok.com')
    ]

    const merged = mergeDashboardSessions({
      stored: [oldStored],
      liveEvents: recentEvents,
      boundaryMs,
      timeZone: 'UTC'
    })

    expect(merged).toHaveLength(2)
    expect(merged[0].source).toBe('rollup')
    expect(merged[0].activeMs).toBe(120_000)
    expect(merged[1].source).toBe('live')
    expect(merged[1].activeMs).toBe(60_000)
    expect(merged[1].startMs).toBe(recentStart)
  })

  it('never double counts across the boundary, including a session that spans it', () => {
    // Session before boundary (covered by stored row; raw events also provided
    // via lookback read and must NOT duplicate it).
    const preStart = Date.parse('2027-01-01T20:00:00Z')
    const preEvents = [ev(preStart, 30_000), ev(preStart + 60_000, 30_000)]
    const preStored = storedRowFor(preEvents)

    // Straddling session starts Dec 31/Jan 1 UTC 23:55 and ends Jan 2 00:15:
    // stored row exists (started_at < boundary) and must be DROPPED in favor
    // of the single live rebuild from raw events.
    const spanStart = Date.parse('2027-01-01T23:55:00Z')
    const spanEvents: ScoreEventWithTimestamp[] = []
    for (let m = 0; m <= 20; m += 1) {
      spanEvents.push(ev(spanStart + m * 60_000, 50_000, 'chatgpt.com'))
    }
    const spanStored = storedRowFor(spanEvents) // ended_at Jan 2 00:15 >= boundary

    // Session after boundary.
    const afterStart = Date.parse('2027-01-02T08:00:00Z')
    const afterEvents = [ev(afterStart, 40_000, 'claude.ai'), ev(afterStart + 120_000, 40_000, 'claude.ai')]

    const merged = mergeDashboardSessions({
      stored: [preStored, spanStored],
      liveEvents: [...preEvents, ...spanEvents, ...afterEvents],
      boundaryMs,
      timeZone: 'UTC',
      minLocalDate: '2027-01-01',
      maxLocalDate: '2027-01-03'
    })

    expect(merged).toHaveLength(3)
    expect(merged.map((s) => s.source)).toEqual(['rollup', 'live', 'live'])

    const preCount = merged.filter((s) => s.startMs === preStart).length
    const spanCount = merged.filter((s) => s.startMs === spanStart).length
    const afterCount = merged.filter((s) => s.startMs === afterStart).length
    expect(preCount).toBe(1)
    expect(spanCount).toBe(1)
    expect(afterCount).toBe(1)

    // Pre session from rollup has its stored values; straddler has its FULL span
    // (not split into two half sessions).
    const spanned = merged.find((s) => s.startMs === spanStart) as NormalizedSession
    expect(spanned.activeMs).toBe(spanEvents.length * 50_000)
    expect(spanned.wallMs).toBe(20 * 60_000 + 50_000)
    expect(spanned.focusRatio).toBeCloseTo(spanned.activeMs / spanned.wallMs, 6)
  })

  it('assigns a session to the local calendar day it started (sessions use started_at)', () => {
    // Session starts 2026-12-31T23:55Z and ends 2027-01-01T00:40Z: local start
    // date is Dec 31 in UTC and Jan 1 in Asia/Manila (local start 07:55 Jan 1).
    const start = Date.parse('2026-12-31T23:55:00Z')
    const events = new Array(46).fill(0).map((_, i) =>
      ev(start + i * 60_000, 40_000, 'grok.com')
    )
    const stored = [storedRowFor(events)]
    // Choose boundary after this session so it comes from rollup (endMs Jan 1 00:40 < boundary).
    const utcBoundary = Date.parse('2027-01-03T00:00:00Z')
    const utcOnly = mergeDashboardSessions({
      stored,
      liveEvents: events,
      boundaryMs: utcBoundary,
      timeZone: 'UTC',
      minLocalDate: '2026-12-31',
      maxLocalDate: '2026-12-31'
    })
    expect(utcOnly).toHaveLength(1)
    expect(utcOnly[0].source).toBe('rollup')

    const manilaDec31 = mergeDashboardSessions({
      stored,
      liveEvents: events,
      boundaryMs: utcBoundary,
      timeZone: 'Asia/Manila',
      minLocalDate: '2026-12-31',
      maxLocalDate: '2026-12-31'
    })
    expect(manilaDec31).toHaveLength(0)

    const manilaJan1 = mergeDashboardSessions({
      stored,
      liveEvents: events,
      boundaryMs: utcBoundary,
      timeZone: 'Asia/Manila',
      minLocalDate: '2027-01-01',
      maxLocalDate: '2027-01-01'
    })
    expect(manilaJan1).toHaveLength(1)
  })
})
