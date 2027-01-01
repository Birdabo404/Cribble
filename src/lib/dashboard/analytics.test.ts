import { describe, expect, it } from 'vitest'
import type { ScoreEventWithTimestamp } from '@/lib/scoring'
import { TOP_TOOLS_ROLLUP_LIMIT } from '@/lib/userStats'
import { rankToolsFromEvents } from '@/lib/topTools'
import { TOOL_TAXONOMY } from '@/lib/toolTaxonomy'
import {
  buildOtherToolsSummary,
  buildTokensSummary,
  buildToolsRows,
  computeChangePct,
  computeDashboardAnalytics,
  computeFocusPct,
  computeToolSwitches,
  sessionLengthBucket,
  type DashboardAgentUsageRow
} from './analytics'
import type { NormalizedSession } from './sessions'
import { getDashboardRangeWindow } from './range'

function rawEvent(
  timestamp: string,
  domain: string,
  activeMs = 60_000,
  visits = 0
): ScoreEventWithTimestamp {
  return {
    id: rawIdCounter++,
    timestamp,
    domain,
    active_ms: activeMs,
    total_ms: activeMs,
    visits
  }
}

let rawIdCounter = 1

function orderedRawEvents(
  fromIso: string,
  count: number,
  stepMs: number,
  domain: string,
  activeMs: number
): ScoreEventWithTimestamp[] {
  const start = Date.parse(fromIso)
  return Array.from({ length: count }, (_, i) => ({
    id: start + i,
    timestamp: new Date(start + i * stepMs).toISOString(),
    domain,
    active_ms: activeMs,
    total_ms: activeMs,
    visits: 0
  }))
}

function normSession(input: {
  startMs: number
  activeMs: number
  wallMs?: number
  toolName?: string
  domain?: string
}): NormalizedSession {
  const domain = input.domain ?? 'grok.com'
  const toolName = input.toolName ?? 'Grok'
  const wallMs = input.wallMs ?? input.activeMs
  return {
    domain,
    tool: toolName,
    startMs: input.startMs,
    endMs: input.startMs + input.activeMs,
    activeMs: input.activeMs,
    wallMs,
    visits: 1,
    focusRatio: wallMs > 0 ? input.activeMs / wallMs : 0,
    source: 'rollup'
  }
}

const DAY_SOURCE = { rollupThrough: '2026-12-31', liveFrom: '2027-01-01' }

const FOCUSED_EVENTS_SAMPLE_BASE = Date.parse('2027-01-05T10:00:00Z')

describe('dashboard KPIs and change math', () => {
  it('computes changePct null for zero previous and exact percentage otherwise', () => {
    expect(computeChangePct(100, 0)).toBeNull()
    expect(computeChangePct(0, 0)).toBeNull()
    expect(computeChangePct(150, 100)).toBe(50)
    expect(computeChangePct(50, 100)).toBe(-50)
  })

  it('computes weighted focus math from session active and wall time', () => {
    expect(computeFocusPct([{ activeMs: 60_000, wallMs: 100_000 }])).toBe(60)
    expect(
      computeFocusPct([
        { activeMs: 30_000, wallMs: 100_000 },
        { activeMs: 50_000, wallMs: 50_000 }
      ])
    ).toBe(53.33)
    expect(computeFocusPct([])).toBe(0)
  })

  it('computes summary KPIs with changePct and focus delta from sessions', () => {
    const window = getDashboardRangeWindow({
      rangeKey: '7d',
      timeZone: 'UTC',
      nowMs: Date.parse('2027-01-10T16:00:00Z')
    })
    const base = FOCUSED_EVENTS_SAMPLE_BASE
    const currSessions = [
      normSession({ startMs: base, activeMs: 60_000, wallMs: 100_000 }),
      normSession({
        startMs: base + 60 * 60_000,
        activeMs: 40_000,
        wallMs: 50_000
      })
    ]
    const prevSessions = [
      normSession({
        startMs: Date.parse('2027-01-01T10:00:00Z'),
        activeMs: 30_000,
        wallMs: 100_000
      })
    ]

    const result = computeDashboardAnalytics({
      window,
      timezone: 'UTC',
      timezoneSource: 'query',
      events: [],
      sessions: [...currSessions, ...prevSessions],
      sessionsSource: DAY_SOURCE,
      agentRows: [],
      hasAgentUsage: false
    })

    // Sessions = 2 vs prev 1 -> +100%.
    expect(result.kpis.sessions).toEqual({ value: 2, prev: 1, changePct: 100 })
    // Focus current = (60+40)/(100+50) = 100/150 -> 66.67, prev = 30/100 -> 30, pts = 36.67
    expect(result.kpis.focusPct.value).toBe(66.67)
    expect(result.kpis.focusPct.prev).toBe(30)
    expect(result.kpis.focusPct.changePts).toBe(36.67)
  })
})

describe('dashboard tools ordering, share and change math', () => {
  it('matches rankToolsFromEvents order including cap and ties and computes share deltas', () => {
    const domains = [...new Set(Object.keys(TOOL_TAXONOMY))]
    expect(domains.length).toBeGreaterThan(TOP_TOOLS_ROLLUP_LIMIT + 2)

    const currentEvents: ScoreEventWithTimestamp[] = []
    domains.slice(0, TOP_TOOLS_ROLLUP_LIMIT + 5).forEach((domain, idx) => {
      const start = Date.UTC(2027, 0, 6, 8, 0) + idx * 4 * 3_600_000
      // Stagger inside 2027-01-06, 1h+ gaps so sessions do not merge across domains.
      const reps = (domains.length - idx) % 5 + (idx % 3)
      for (let r = 0; r < reps + 1; r += 1) {
        currentEvents.push(...orderedRawEvents(
          new Date(start + r * 7 * 60_000 + 90 * 60_000).toISOString(),
          3,
          60_000,
          domain,
          45_000 + idx * 1_000
        ))
      }
    })

    const prevEvents = [
      ...orderedRawEvents('2027-01-02T10:00:00Z', 4, 60_000, 'grok.com', 60_000),
      ...orderedRawEvents('2027-01-02T20:00:00Z', 2, 60_000, 'claude.ai', 30_000)
    ]

    const rankedCurrent = rankToolsFromEvents(currentEvents)
    const rows = buildToolsRows({ currentEvents, prevEvents, currentSessions: [] })

    expect(rows.map((r) => r.name)).toEqual(
      rankedCurrent.slice(0, TOP_TOOLS_ROLLUP_LIMIT).map((r) => r.name)
    )
    expect(rows.every((row) => row.domain.length > 0)).toBe(true)

    const prevRanked = rankToolsFromEvents(prevEvents)
    const prevTotalScore = prevRanked.reduce((s, t) => s + t.score, 0)
    const currTotalScore = rankedCurrent.reduce((s, t) => s + t.score, 0)

    for (const row of rows) {
      const expectedShare = currTotalScore > 0 ? Math.round((row.score / currTotalScore) * 10_000) / 100 : 0
      expect(row.sharePct).toBe(expectedShare)
      const prevScore = prevRanked.find((t) => t.name === row.name)?.score ?? 0
      const expectedPrevShare = prevTotalScore > 0
        ? Math.round((prevScore / prevTotalScore) * 10_000) / 100
        : 0
      expect(row.prevSharePct).toBe(expectedPrevShare)
      expect(row.shareChangePts).toBe(Math.round((expectedShare - expectedPrevShare) * 100) / 100)
      expect(typeof row.vendor).toBe('string')
      expect(typeof row.category).toBe('string')
      expect(typeof row.activeMs).toBe('number')
      expect(typeof row.visits).toBe('number')
    }
  })

  it('preserves rankToolsFromEvents order on exact ties rather than alphabetical re-sorting', () => {
    // Two events with identical values placed so order in map insertion is Grok then Claude.
    const events = [
      rawEvent('2027-01-06T10:00:00Z', 'chatgpt.com', 30_000),
      rawEvent('2027-01-06T20:00:00Z', 'grok.com', 30_000)
    ]
    const ranked = rankToolsFromEvents(events)
    const rows = buildToolsRows({ currentEvents: events, prevEvents: [], currentSessions: [] })
    expect(rows.map((r) => r.name)).toEqual(ranked.map((r) => r.name))
    expect(new Set(rows.map((r) => r.score)).size).toBe(1)
  })
})

describe('dashboard patterns and local bucketing', () => {
  it('buckets hours and weekdays in local time and computes avgActiveMs (Manila example)', () => {
    // 7d window ending 2027-01-01 in Asia/Manila (local now = 2027-01-01 08:00+08).
    const window = getDashboardRangeWindow({
      rangeKey: '7d',
      timeZone: 'Asia/Manila',
      nowMs: Date.parse('2027-01-01T08:00:00+08:00')
    })
    expect(window.end).toBe('2027-01-01')
    expect(window.start).toBe('2026-12-26')

    const event = rawEvent('2026-12-31T17:30:00Z', 'grok.com', 60_000)

    const manila = computeDashboardAnalytics({
      window,
      timezone: 'Asia/Manila',
      timezoneSource: 'query',
      events: [event],
      sessions: [],
      sessionsSource: DAY_SOURCE,
      agentRows: [],
      hasAgentUsage: false
    })

    expect(manila.daily.find((d) => d.date === '2027-01-01')!.activeMs).toBe(60_000)
    expect(manila.daily.find((d) => d.date === '2026-12-31')!.activeMs).toBe(0)
    expect(manila.patterns.hours).toHaveLength(24)
    expect(manila.patterns.hours[1]).toEqual({
      hour: 1,
      activeMs: 60_000,
      avgActiveMs: Math.round((60_000 / 7) * 10) / 10
    })

    // 2027-01-01 is Friday -> weekday 4 with Monday = 0, all 7 weekdays occur once.
    expect(manila.patterns.weekdays.map((w) => w.weekday)).toEqual([0, 1, 2, 3, 4, 5, 6])
    const fri = manila.patterns.weekdays[4]
    expect(fri).toEqual({ weekday: 4, activeMs: 60_000, avgActiveMs: 60_000, days: 1 })

    const utcWindow = getDashboardRangeWindow({
      rangeKey: '7d',
      timeZone: 'UTC',
      nowMs: Date.parse('2027-01-01T00:00:00Z')
    })
    const utc = computeDashboardAnalytics({
      window: utcWindow,
      timezone: 'UTC',
      timezoneSource: 'query',
      events: [event],
      sessions: [],
      sessionsSource: DAY_SOURCE,
      agentRows: [],
      hasAgentUsage: false
    })
    // 17:30Z lands on 2026-12-31 in UTC and its active time sits in hour 17.
    expect(utc.daily.find((d) => d.date === '2026-12-31')!.activeMs).toBe(60_000)
    expect(utc.daily.find((d) => d.date === '2027-01-01')!.activeMs).toBe(0)
    expect(utc.patterns.hours[17].activeMs).toBe(60_000)
    expect(utc.patterns.weekdays[3].activeMs).toBe(60_000) // 2026-12-31 is Thursday (index 3)
  })

  it('computes session length buckets, median, deep and short counts, and tool switches', () => {
    const window = getDashboardRangeWindow({
      rangeKey: '7d',
      timeZone: 'UTC',
      nowMs: Date.parse('2027-01-10T16:00:00Z')
    })
    const base = Date.parse('2027-01-07T08:00:00Z')
    const sessions = [
      normSession({ startMs: base, activeMs: 25_000, toolName: 'Grok' }),
      normSession({ startMs: base + 2 * 3_600_000, activeMs: 300_000, toolName: 'Claude', domain: 'claude.ai' }),
      normSession({ startMs: base + 6 * 3_600_000, activeMs: 600_000, toolName: 'Cursor', domain: 'cursor.com' }),
      normSession({ startMs: base + 10 * 3_600_000, activeMs: 80_000, toolName: 'ChatGPT', domain: 'chatgpt.com' })
    ]

    const result = computeDashboardAnalytics({
      window,
      timezone: 'UTC',
      timezoneSource: 'query',
      events: [],
      sessions,
      sessionsSource: DAY_SOURCE,
      agentRows: [],
      hasAgentUsage: false
    })

    expect(sessionLengthBucket(59_999)).toBe('<1m')
    expect(sessionLengthBucket(60_000)).toBe('1-5m')
    expect(sessionLengthBucket(300_000)).toBe('5-15m')
    expect(sessionLengthBucket(900_000)).toBe('15-30m')
    expect(sessionLengthBucket(1_800_000)).toBe('30m+')

    expect(result.patterns.sessionLengths).toEqual([
      { bucket: '<1m', count: 1 },
      { bucket: '1-5m', count: 1 },
      { bucket: '5-15m', count: 2 },
      { bucket: '15-30m', count: 0 },
      { bucket: '30m+', count: 0 }
    ])
    expect(result.patterns.medianSessionActiveMs).toBe(190_000)
    expect(result.patterns.deepSessions).toBe(1)
    expect(result.patterns.shortSessions).toBe(0)
    expect(result.patterns.peakWindow).toBeNull() // events array was empty
  })

  it('computes best 3 hour window share and counts tool switches within 30 minutes', () => {
    expect(sessionLengthBucket(0)).toBe('<1m')

    // Tool switches: Grok at 0, Claude at 15m (switch for Grok?), Cursor at 60m (gap 45m, no switch).
    const switches = computeToolSwitches([
      normSession({ startMs: 60 * 60_000, activeMs: 1_000, toolName: 'Cursor', domain: 'cursor.com' }),
      normSession({ startMs: 0, activeMs: 1_000, toolName: 'Grok', domain: 'grok.com' }),
      normSession({ startMs: 15 * 60_000, activeMs: 1_000, toolName: 'Claude', domain: 'claude.ai' })
    ])
    expect(switches).toBe(1)

    // Hours 20 and 21 and 22 get 90k each; total active in window = 300k.
    const window = getDashboardRangeWindow({
      rangeKey: '7d',
      timeZone: 'UTC',
      nowMs: Date.parse('2027-01-10T16:00:00Z')
    })
    const peakEvents = [
      rawEvent('2027-01-08T20:05:00Z', 'grok.com', 90_000),
      rawEvent('2027-01-08T21:05:00Z', 'grok.com', 90_000),
      rawEvent('2027-01-08T22:05:00Z', 'grok.com', 90_000),
      rawEvent('2027-01-08T06:05:00Z', 'grok.com', 30_000)
    ]
    const result = computeDashboardAnalytics({
      window,
      timezone: 'UTC',
      timezoneSource: 'query',
      events: peakEvents,
      sessions: [],
      sessionsSource: DAY_SOURCE,
      agentRows: [],
      hasAgentUsage: false
    })
    expect(result.patterns.peakWindow).toEqual({
      startHour: 20,
      endHour: 23,
      sharePct: 90
    })
    // deep & short flags with these 3 peak/chat sessions extra test:
    const withLimits = computeDashboardAnalytics({
      window,
      timezone: 'UTC',
      timezoneSource: 'query',
      events: peakEvents,
      sessions: [
        normSession({ startMs: Date.parse('2027-01-08T05:00:00Z'), activeMs: 10_000 }),
        normSession({ startMs: Date.parse('2027-01-08T06:00:00Z'), activeMs: 600_000 })
      ],
      sessionsSource: DAY_SOURCE,
      agentRows: [],
      hasAgentUsage: false
    })
    expect(withLimits.patterns.shortSessions).toBe(1)
    expect(withLimits.patterns.deepSessions).toBe(1)
  })
})

describe('dashboard tokens summary', () => {
  const baseRow: DashboardAgentUsageRow = {
    date: '2027-01-06',
    client_id: 'c1',
    input_tokens: 700,
    output_tokens: 900,
    cache_creation_tokens: 100,
    cache_read_tokens: 300,
    total_tokens: 2_000,
    cost_usd: '1.25',
    cli_version: '1.2.0',
    ingested_at: '2027-01-06T01:00:00Z',
    agents: ['claude-code'],
    models: ['claude-sonnet-4']
  }

  it('returns null tokens when user has no agent usage rows at all', () => {
    expect(
      buildTokensSummary({ currentRows: [baseRow], prevRows: [], connected: false })
    ).toBeNull()
  })

  it('sums tokens and cost, computes cacheHitPct and picks labels present on most days', () => {
    const row1 = { ...baseRow, date: '2027-01-06' }
    const row2 = {
      ...baseRow,
      date: '2027-01-07',
      total_tokens: '4000',
      cost_usd: '0.5',
      cache_read_tokens: 300,
      agents: ['codex'] as string[],
      models: ['gpt-5']
    }
    const prev = { ...baseRow, date: '2027-01-02', total_tokens: 800 }
    const summary = buildTokensSummary({
      currentRows: [row1, row2],
      prevRows: [prev],
      connected: true
    })!
    expect(summary.connected).toBe(true)
    expect(summary.totalTokens).toBe(6_000)
    expect(summary.prevTotalTokens).toBe(800)
    expect(summary.estimatedCostUsd).toBe(1.75)
    expect(summary.costSelfReported).toBe(true)
    // cacheHit = 600 / (1400 + 600) = 30%
    expect(summary.cacheHitPct).toBe(30)
    // claude-code present on 2 dates vs codex on 1 date -> top agent is Claude Code label.
    expect(summary.topAgent).toBe('Claude Code')
    expect(typeof summary.topModel).toBe('string')
  })
})

describe('dashboard otherTools aggregation (4c)', () => {
  it('is null when at most TOP_TOOLS_ROLLUP_LIMIT tools exist', () => {
    expect(
      buildOtherToolsSummary({
        currentEvents: [
          rawEvent('2027-01-07T10:00:00Z', 'grok.com', 60_000),
          rawEvent('2027-01-07T20:00:00Z', 'claude.ai', 60_000)
        ],
        currentSessions: []
      })
    ).toBeNull()
  })

  it('aggregates the tools beyond TOP_TOOLS_ROLLUP_LIMIT when extra tools exist', () => {
    const distinctToolNames = new Set<string>()
    const domains: string[] = []
    for (const domain of Object.keys(TOOL_TAXONOMY)) {
      domains.push(domain)
      const rankedProbe = rankToolsFromEvents([rawEvent('2027-01-07T10:00:00Z', domain, 60_000)])
      for (const r of rankedProbe) distinctToolNames.add(r.name)
      if (distinctToolNames.size > TOP_TOOLS_ROLLUP_LIMIT + 2) break
    }

    const events: ScoreEventWithTimestamp[] = []
    domains.forEach((domain, idx) => {
      events.push(
        rawEvent(
          new Date(Date.UTC(2027, 0, 7, 4, 0, 0) + (idx + 1) * 90 * 60_000).toISOString(),
          domain,
          60_000 + (idx + 1) * 10_000
        )
      )
    })

    const rankedAll = rankToolsFromEvents(events)
    expect(rankedAll.length).toBeGreaterThan(TOP_TOOLS_ROLLUP_LIMIT)
    const expectedOthers = rankedAll.slice(TOP_TOOLS_ROLLUP_LIMIT)

    const sessions = [
      normSession({
        startMs: Date.parse('2027-01-07T20:00:00Z'),
        activeMs: 10_000,
        toolName: expectedOthers[0].name
      }),
      normSession({
        startMs: Date.parse('2027-01-07T21:00:00Z'),
        activeMs: 10_000,
        toolName: rankedAll[0].name
      })
    ]
    const summary = buildOtherToolsSummary({ currentEvents: events, currentSessions: sessions })
    expect(summary).not.toBeNull()
    expect(summary!.count).toBe(expectedOthers.length)
    expect(summary!.score).toBe(expectedOthers.reduce((s, t) => s + t.score, 0))
    expect(summary!.activeMs).toBe(expectedOthers.reduce((s, t) => s + t.active_ms, 0))
    expect(summary!.visits).toBe(expectedOthers.reduce((s, t) => s + t.visits, 0))
    expect(summary!.sessions).toBe(1)
    const allScoreSum = rankedAll.reduce((s, t) => s + t.score, 0)
    expect(summary!.sharePct).toBe(
      Math.round((summary!.score / allScoreSum) * 10_000) / 100
    )
  })
})
