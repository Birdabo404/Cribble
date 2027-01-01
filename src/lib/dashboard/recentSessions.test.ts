import { describe, expect, it } from 'vitest'
import type { NormalizedSession } from './sessions'
import {
  decodeRecentSessionCursor,
  DEFAULT_SESSIONS_LIMIT,
  MAX_SESSIONS_LIMIT,
  encodeRecentSessionCursor,
  paginateRecentSessions,
  parseSessionsLimit,
  toRecentSessionItem
} from './recentSessions'

const DOMAINS = [
  'claude.ai',
  'grok.com',
  'chatgpt.com',
  'cursor.com',
  'kimi.com',
  'perplexity.ai'
]

function makeSession(input: {
  startMs: number
  endMs: number
  domain: string
  tool?: string
  activeMs?: number
  wallMs?: number
  source?: 'rollup' | 'live'
}): NormalizedSession {
  const activeMs = input.activeMs ?? 60_000
  const wallMs = input.wallMs ?? activeMs + 10_000
  return {
    domain: input.domain,
    tool: input.tool ?? input.domain,
    startMs: input.startMs,
    endMs: input.endMs,
    activeMs,
    wallMs,
    visits: 1,
    focusRatio: wallMs > 0 ? activeMs / wallMs : 0,
    source: input.source ?? 'live'
  }
}

describe('recent sessions pagination', () => {
  it('parses limits with default 8 and maximum 50', () => {
    expect(parseSessionsLimit(null)).toBe(DEFAULT_SESSIONS_LIMIT)
    expect(parseSessionsLimit(undefined)).toBe(8)
    expect(parseSessionsLimit('')).toBe(8)
    expect(parseSessionsLimit('5')).toBe(5)
    expect(parseSessionsLimit('1')).toBe(1)
    expect(parseSessionsLimit('50')).toBe(50)
    expect(parseSessionsLimit('500')).toBe(MAX_SESSIONS_LIMIT)
    expect(parseSessionsLimit('0')).toBe(8)
    expect(parseSessionsLimit('-3')).toBe(8)
    expect(parseSessionsLimit('abc')).toBe(8)
  })

  it('formats fields and computes focusPct or null when wallMs is 0', () => {
    const item = toRecentSessionItem(
      makeSession({
        startMs: Date.parse('2027-01-02T10:00:00Z'),
        endMs: Date.parse('2027-01-02T10:01:00Z'),
        domain: 'grok.com',
        tool: 'Grok',
        activeMs: 45_000,
        wallMs: 90_000
      })
    )
    expect(item).toEqual({
      tool: 'Grok',
      domain: 'grok.com',
      startedAt: '2027-01-02T10:00:00.000Z',
      endedAt: '2027-01-02T10:01:00.000Z',
      wallMs: 90_000,
      activeMs: 45_000,
      focusPct: 50,
      source: 'live'
    })

    const zeroWall = toRecentSessionItem({
      ...makeSession({
        startMs: Date.parse('2027-01-02T10:00:00Z'),
        endMs: Date.parse('2027-01-02T10:00:00Z'),
        domain: 'grok.com'
      }),
      wallMs: 0,
      activeMs: 0
    })
    expect(zeroWall.focusPct).toBeNull()
  })

  it('orders newest first and pages identically with duplicate start times without skipping or repeating', () => {
    const base = Date.parse('2027-01-05T08:00:00Z')
    const all: NormalizedSession[] = []
    // 6 overlapping groups: each has 6 distinct domains with EXACT same startMs,
    // plus 5 singleton sessions at offset times.
    for (let group = 0; group < 6; group += 1) {
      const start = base + group * 2 * 3_600_000
      for (let d = 0; d < DOMAINS.length; d += 1) {
        all.push(
          makeSession({
            startMs: start,
            endMs: start + (d + 2) * 60_000,
            domain: DOMAINS[d],
            activeMs: (d + 1) * 10_000,
            source: group < 2 ? 'rollup' : 'live'
          })
        )
      }
    }
    for (let extra = 0; extra < 5; extra += 1) {
      const start = base + (6 + extra) * 90 * 60_000
      all.push(makeSession({ startMs: start, endMs: start + 180_000, domain: 'meta.ai' }))
    }
    expect(all).toHaveLength(41)

    // Shuffle input to prove sort handles unsorted input.
    const shuffled = [...all].reverse()
    const full = paginateRecentSessions({ sessions: shuffled, limit: 50 })
    expect(full.sessions).toHaveLength(41)
    expect(full.total).toBe(41)
    expect(full.nextCursor).toBeNull()
    const fullIds = full.sessions.map((s) => `${s.domain}|${s.startedAt}|${s.endedAt}`)

    const collected: typeof full.sessions = []
    let cursor: string | null = null
    let pages = 0
    for (let round = 0; round < 30; round += 1) {
      const page = paginateRecentSessions({ sessions: shuffled, limit: 4, cursor })
      expect(page.total).toBe(41)
      pages += 1
      collected.push(...page.sessions)
      if (page.nextCursor === null) break
      expect(page.nextCursor).not.toBe(cursor)
      cursor = page.nextCursor
    }

    expect(pages).toBeGreaterThan(5)
    expect(collected).toHaveLength(41)
    const ids = collected.map((s) => `${s.domain}|${s.startedAt}|${s.endedAt}`)
    expect(new Set(ids).size).toBe(41)
    expect(ids).toEqual(fullIds)

    // Verify non-increasing startedAt order in final list.
    const times = collected.map((s) => Date.parse(s.startedAt))
    for (let i = 1; i < times.length; i += 1) {
      expect(times[i]).toBeLessThanOrEqual(times[i - 1])
    }
  })

  it('handles cursor reuse at an exact page boundary without losing or repeating items', () => {
    const base = Date.parse('2027-01-05T08:00:00Z')
    const sessions = Array.from({ length: 12 }, (_, idx) =>
      makeSession({
        startMs: base - idx * 3_600_000,
        endMs: base - idx * 3_600_000 + 60_000,
        domain: DOMAINS[idx % DOMAINS.length]
      })
    )
    const samplePos = { startMs: base, domain: 'meta.ai', endMs: base + 60_000, source: 'rollup' as const }
    const roundTrip = decodeRecentSessionCursor(encodeRecentSessionCursor(samplePos))
    expect(roundTrip).toEqual(samplePos)
    expect(decodeRecentSessionCursor('not base64 $$')).toBeNull()

    const p1 = paginateRecentSessions({ sessions, limit: 6 })
    expect(p1.sessions).toHaveLength(6)
    expect(p1.nextCursor).not.toBeNull()

    const p2 = paginateRecentSessions({ sessions, limit: 6, cursor: p1.nextCursor })
    expect(p2.sessions).toHaveLength(6)
    expect(p2.nextCursor).toBeNull()
    expect(p1.total).toBe(12)
  })
})
