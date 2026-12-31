import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resetEventsIdentityCache } from '@/lib/eventsIdentity'
import type { WrapPersonaId } from './types'

const { identityMock } = vi.hoisted(() => ({
  identityMock: vi.fn()
}))

vi.mock('@/lib/eventsIdentity', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/eventsIdentity')>()
  return {
    ...actual,
    getEventsIdentityColumn: identityMock
  }
})

import {
  computeBusiestDay,
  computeLongestStreak,
  computePeakHour,
  computePersona,
  computeTokensSummary,
  computeTopTools,
  type WrapAgentUsageRow,
  type WrapEventRow,
  type WrapRange,
  type WrapUserRow
} from './aggregate'
import {
  assembleWrapData,
  computeWrap,
  WRAP_2026_RANGE
} from './computeWrap'
import type { WrapData } from './types'

type MockRow = Record<string, unknown>

function createMockSupabase(tables: Record<string, MockRow[]>) {
  const calls: Array<{
    table: string
    method: string
    args: unknown[]
  }> = []

  function makeBuilder(table: string) {
    const filters: Array<(row: MockRow) => boolean> = []
    const orders: Array<{ column: string; ascending: boolean }> = []
    let rangeBounds: [number, number] | null = null
    let limitCount: number | null = null
    let headCount = false
    let columns = ''

    const run = () => {
      let rows = (tables[table] ?? []).filter((row) =>
        filters.every((predicate) => predicate(row))
      )
      for (const order of [...orders].reverse()) {
        rows = [...rows].sort((a, b) => {
          const left = String(a[order.column] ?? '')
          const right = String(b[order.column] ?? '')
          return order.ascending
            ? left.localeCompare(right)
            : right.localeCompare(left)
        })
      }

      const count = rows.length
      if (rangeBounds) {
        rows = rows.slice(rangeBounds[0], rangeBounds[1] + 1)
      } else if (limitCount !== null) {
        rows = rows.slice(0, limitCount)
      }

      if (!headCount && columns) {
        const keys = columns.split(',').map((key) => key.trim())
        rows = rows.map((row) =>
          Object.fromEntries(keys.map((key) => [key, row[key]]))
        )
      }

      return { data: rows, count: headCount ? count : null, error: null }
    }

    const builder: Record<string, unknown> = {
      select: (cols: string, opts?: { count?: string; head?: boolean }) => {
        columns = cols
        if (opts?.head) headCount = true
        return builder
      },
      eq: (col: string, val: unknown) => {
        calls.push({ table, method: 'eq', args: [col, val] })
        filters.push((row) => row[col] === val)
        return builder
      },
      not: (col: string, op: string, val: unknown) => {
        calls.push({ table, method: 'not', args: [col, op, val] })
        if (op === 'is' && val === null) filters.push((row) => row[col] !== null)
        return builder
      },
      gte: (col: string, val: unknown) => {
        filters.push((row) => String(row[col]) >= String(val))
        return builder
      },
      lte: (col: string, val: unknown) => {
        filters.push((row) => String(row[col]) <= String(val))
        return builder
      },
      lt: (col: string, val: unknown) => {
        filters.push((row) => String(row[col]) < String(val))
        return builder
      },
      or: (expr: string) => {
        // Keyset cursor filter: timestamp.gt.<ts>,and(timestamp.eq.<ts>,id.gt.<id>)
        const gtMatch = expr.match(/^timestamp\.gt\.([^,]+),and\(timestamp\.eq\.([^,]+),id\.gt\.([^)]+)\)$/)
        if (gtMatch) {
          const [, gtTs, eqTs, gtId] = gtMatch
          filters.push((row) => {
            const ts = String(row.timestamp)
            return ts > gtTs || (ts === eqTs && Number(row.id) > Number(gtId))
          })
        }
        return builder
      },
      order: (column: string, opts?: { ascending?: boolean }) => {
        orders.push({ column, ascending: opts?.ascending !== false })
        return builder
      },
      limit: (n: number) => {
        limitCount = n
        return builder
      },
      range: (from: number, to: number) => {
        rangeBounds = [from, to]
        return builder
      },
      maybeSingle: async () => {
        const result = run()
        return { data: result.data[0] ?? null, error: null }
      },
      then: (
        onFulfilled?: ((value: ReturnType<typeof run>) => unknown) | null,
        onRejected?: ((reason: unknown) => unknown) | null
      ) => Promise.resolve(run()).then(onFulfilled, onRejected)
    }
    return builder
  }

  return {
    supabase: { from: (table: string) => makeBuilder(table) } as never,
    calls
  }
}

function userRow(overrides: Partial<WrapUserRow> = {}): WrapUserRow {
  return {
    id: 42,
    twitter_username: 'birdabo',
    twitter_name: 'Birdabo',
    twitter_profile_image: 'https://example.com/avatar.png',
    subscription_tier: 'FREE',
    status: 'active',
    metadata: {},
    ...overrides
  }
}

let nextEventId = 1

function heartbeat(
  timestamp: string,
  activeMs: number,
  domain = 'claude.ai'
): WrapEventRow {
  return {
    id: nextEventId++,
    timestamp,
    domain,
    active_ms: activeMs,
    total_ms: activeMs,
    visits: 0
  }
}

function visit(
  timestamp: string,
  wallMs: number,
  domain = 'claude.ai'
): WrapEventRow {
  return {
    id: nextEventId++,
    timestamp,
    domain,
    active_ms: wallMs,
    total_ms: wallMs,
    visits: 1
  }
}

function usageRow(
  date: string,
  tokens: number | string,
  overrides: Partial<WrapAgentUsageRow> = {}
): WrapAgentUsageRow {
  return {
    date,
    client_id: 'client-a',
    total_tokens: tokens,
    cost_usd: '0',
    agents: null,
    models: null,
    timezone: 'UTC',
    ingested_at: `${date}T12:00:00.000Z`,
    ...overrides
  }
}

function assemble(overrides: {
  range?: WrapRange
  timezone?: string
  events?: WrapEventRow[]
  agentRows?: WrapAgentUsageRow[]
  rankPosition?: number | null
  rankOutOf?: number | null
  nowMs?: number
  user?: WrapUserRow
} = {}): WrapData {
  return assembleWrapData({
    user: overrides.user ?? userRow(),
    range: overrides.range ?? WRAP_2026_RANGE,
    timezone: overrides.timezone ?? 'UTC',
    events: overrides.events ?? [],
    agentRows: overrides.agentRows ?? [],
    rankPosition: overrides.rankPosition ?? null,
    rankOutOf: overrides.rankOutOf ?? null,
    nowMs: overrides.nowMs ?? Date.parse('2027-01-15T00:00:00.000Z')
  })
}

beforeEach(() => {
  nextEventId = 1
  identityMock.mockReset()
  identityMock.mockResolvedValue('twitter_user_id')
  resetEventsIdentityCache()
})

describe('computeWrap: longestStreak', () => {
  it('breaks runs across gaps, handles Jan 31 -> Feb 1 and Feb 28 -> Mar 1, and breaks ties by latest end', () => {
    const events = [
      heartbeat('2026-01-30T10:00:00.000Z', 60_000),
      heartbeat('2026-01-31T10:00:00.000Z', 60_000),
      heartbeat('2026-02-01T10:00:00.000Z', 60_000),
      // gap on Feb 2
      heartbeat('2026-02-27T10:00:00.000Z', 60_000),
      heartbeat('2026-02-28T10:00:00.000Z', 60_000),
      heartbeat('2026-03-01T10:00:00.000Z', 60_000)
    ]
    const wrap = assemble({ events })
    expect(wrap.longestStreak).toEqual({
      days: 3,
      start: '2026-02-27',
      end: '2026-03-01'
    })
  })

  it('handles leap day Feb 29 2026 boundaries (2026 is non-leap: Feb 28 -> Mar 1)', () => {
    const events = [
      heartbeat('2026-02-28T12:00:00.000Z', 60_000),
      heartbeat('2026-03-01T12:00:00.000Z', 60_000)
    ]
    expect(computeLongestStreak(assemble({ events }).daily)).toEqual({
      days: 2,
      start: '2026-02-28',
      end: '2026-03-01'
    })
  })

  it('counts CLI token-only days as active streak days and ignores gaps after now', () => {
    const wrap = assemble({
      agentRows: [
        usageRow('2026-03-10', 100),
        usageRow('2026-03-11', 0),
        usageRow('2026-03-12', '250')
      ],
      nowMs: Date.parse('2026-03-13T00:00:00.000Z')
    })
    expect(wrap.totals.activeDays).toBe(2)
    expect(wrap.longestStreak).toEqual({ days: 1, start: '2026-03-12', end: '2026-03-12' })
  })

  it('prefers a longer run even if an earlier run is older, and handles non-leap month ends directly', () => {
    const days = [
      { date: '2026-01-30', activeMs: 1, tokens: 0 },
      { date: '2026-01-31', activeMs: 1, tokens: 0 },
      { date: '2026-02-01', activeMs: 0, tokens: 0 },
      { date: '2026-02-02', activeMs: 1, tokens: 0 },
      { date: '2026-02-03', activeMs: 1, tokens: 0 },
      { date: '2026-02-04', activeMs: 1, tokens: 0 }
    ]
    expect(computeLongestStreak(days)).toEqual({
      days: 3,
      start: '2026-02-02',
      end: '2026-02-04'
    })
  })
})

describe('computeWrap: timezone and range boundaries', () => {
  it('buckets UTC events near midnight into the correct local day and filters outside local range', () => {
    const wrap = assemble({
      timezone: 'Asia/Shanghai',
      events: [
        // 2025-12-31 16:30 UTC = 2026-01-01 00:30 Asia/Shanghai -> in range
        heartbeat('2025-12-31T16:30:00.000Z', 120_000),
        // 2025-12-31 15:30 UTC = 2025-12-31 23:30 Asia/Shanghai -> before start
        heartbeat('2025-12-31T15:30:00.000Z', 500_000),
        // 2026-12-31 15:59 UTC = 2026-12-31 23:59 Asia/Shanghai -> in range
        heartbeat('2026-12-31T15:59:00.000Z', 60_000),
        // 2026-12-31 16:01 UTC = 2027-01-01 00:01 Asia/Shanghai -> after end
        heartbeat('2026-12-31T16:01:00.000Z', 900_000)
      ]
    })

    expect(wrap.empty).toBe(false)
    expect(wrap.range.trackedSince).toBe('2026-01-01')
    expect(wrap.totals.activeMs).toBe(180_000)
    expect(wrap.daily[0]).toEqual({ date: '2026-01-01', activeMs: 120_000, tokens: 0 })
    expect(wrap.daily[wrap.daily.length - 1]).toEqual({
      date: '2026-12-31',
      activeMs: 60_000,
      tokens: 0
    })
    expect(wrap.daily).toHaveLength(365)
  })

  it('excludes Dec 31 23:30 local in UTC+14 landing on Jan 1 and Jan 1 00:30 local in UTC-12 landing on Dec 31', () => {
    const kiribati = assemble({
      timezone: 'Pacific/Kiritimati',
      events: [
        // 2025-12-31 10:30 UTC = 2026-01-01 00:30 +14 -> included
        heartbeat('2025-12-31T10:30:00.000Z', 30_000),
        // 2026-12-31 10:30 UTC = 2027-01-01 00:30 +14 -> excluded
        heartbeat('2026-12-31T10:30:00.000Z', 70_000)
      ]
    })
    expect(kiribati.totals.activeMs).toBe(30_000)
    expect(kiribati.daily[kiribati.daily.length - 1]).toEqual({
      date: '2026-12-31',
      activeMs: 0,
      tokens: 0
    })

    const baker = assemble({
      timezone: 'Etc/GMT+12',
      events: [
        // 2026-01-01 11:30 UTC = 2025-12-31 23:30 -12 -> excluded
        heartbeat('2026-01-01T11:30:00.000Z', 70_000),
        // 2026-01-01 12:30 UTC = 2026-01-01 00:30 -12 -> included
        heartbeat('2026-01-01T12:30:00.000Z', 30_000)
      ]
    })
    expect(baker.totals.activeMs).toBe(30_000)
    expect(baker.range.trackedSince).toBe('2026-01-01')
  })

  it('rejects 2025 agent_usage_daily rows in a 2026 wrap even when passed by the DB mock', () => {
    const wrap = assemble({
      agentRows: [
        usageRow('2025-12-31', 10_000_000),
        usageRow('2026-01-05', 1_000),
        usageRow('2026-13-01', 5_000_000),
        usageRow('not-a-date', 5_000_000)
      ]
    })
    expect(wrap.tokens?.total).toBe(1_000)
    expect(wrap.totals.activeDays).toBe(1)
    expect(wrap.range.trackedSince).toBe('2026-01-05')
  })

  it('caps daily at todayInTz while the year is still in progress and never implies a full year of tracking', () => {
    const nowMs = Date.parse('2026-08-10T23:30:00.000Z')
    const wrap = assemble({
      timezone: 'UTC',
      events: [heartbeat('2026-08-01T10:00:00.000Z', 60_000)],
      nowMs
    })
    expect(wrap.range.trackedSince).toBe('2026-08-01')
    expect(wrap.daily[0].date).toBe('2026-08-01')
    expect(wrap.daily[wrap.daily.length - 1].date).toBe('2026-08-10')
    expect(wrap.daily).toHaveLength(10)
  })
})

describe('computeWrap: empty, CLI-only, browser-only users', () => {
  it('returns the exact empty shape when there are zero browser events and zero token rows', () => {
    const wrap = assemble({ rankPosition: 3, rankOutOf: 100 })
    expect(wrap).toEqual({
      version: 1,
      user: {
        username: 'birdabo',
        displayName: 'Birdabo',
        avatarUrl: 'https://example.com/avatar.png',
        isPro: false
      },
      range: {
        kind: 'year',
        label: '2026',
        start: '2026-01-01',
        end: '2026-12-31',
        timezone: 'UTC',
        trackedSince: null
      },
      totals: { activeMs: 0, activeDays: 0, sessions: 0, visits: 0 },
      topTools: [],
      busiestDay: null,
      longestStreak: null,
      peakHour: null,
      tokens: null,
      rank: null,
      daily: [],
      persona: null,
      empty: true
    })
  })

  it('treats visit-only users (no verified activeMs, no tokens) as empty because activeDays is 0', () => {
    const wrap = assemble({
      events: [visit('2026-05-01T10:00:00.000Z', 600_000)]
    })
    expect(wrap.empty).toBe(true)
    expect(wrap.totals.visits).toBe(1)
    expect(wrap.totals.activeMs).toBe(0)
    expect(wrap.range.trackedSince).toBeNull()
    expect(wrap.topTools).toEqual([])
    expect(wrap.persona).toBeNull()
  })

  it('handles a CLI-only user: peakHour null, topTools [], busiestDay by tokens, activeDays counted', () => {
    const wrap = assemble({
      agentRows: [
        usageRow('2026-06-01', 1000, { models: ['claude-sonnet'], agents: ['claude-code'] }),
        usageRow('2026-06-02', 9000, { models: ['gpt-5.2'], agents: ['codex'] }),
        usageRow('2026-06-03', 5000, { models: ['gpt-5.2'], agents: ['codex'] })
      ]
    })
    expect(wrap.empty).toBe(false)
    expect(wrap.peakHour).toBeNull()
    expect(wrap.topTools).toEqual([])
    expect(wrap.busiestDay).toEqual({
      date: '2026-06-02',
      activeMs: 0,
      tokens: 9000
    })
    expect(wrap.totals.activeDays).toBe(3)
    expect(wrap.totals.activeMs).toBe(0)
    expect(wrap.totals.sessions).toBe(0)
    expect(wrap.tokens?.total).toBe(15_000)
    expect(wrap.longestStreak).toEqual({ days: 3, start: '2026-06-01', end: '2026-06-03' })
  })

  it('handles a browser-only user: tokens null, visit rows never inflate activeMs, peakHour falls back to visits', () => {
    const wrap = assemble({
      events: [
        heartbeat('2026-04-10T14:00:00.000Z', 30_000, 'claude.ai'),
        visit('2026-04-10T09:00:00.000Z', 1_800_000, 'chatgpt.com'),
        visit('2026-04-10T09:01:00.000Z', 900_000, 'chatgpt.com')
      ]
    })
    expect(wrap.tokens).toBeNull()
    expect(wrap.totals.activeMs).toBe(30_000)
    expect(wrap.totals.visits).toBe(2)
    expect(wrap.peakHour).toBe(14)

    const visitOnlyActiveElsewhere = assemble({
      events: [
        heartbeat('2026-04-10T14:00:00.000Z', 1_000, 'claude.ai'),
        visit('2026-04-10T09:00:00.000Z', 9_999_999, 'chatgpt.com'),
        visit('2026-04-10T09:01:00.000Z', 9_999_999, 'chatgpt.com')
      ]
    })
    expect(visitOnlyActiveElsewhere.peakHour).toBe(14)

    const zeroActiveWithVisits = assemble({
      events: [
        visit('2026-04-10T09:00:00.000Z', 5_000, 'chatgpt.com'),
        visit('2026-04-10T09:01:00.000Z', 5_000, 'chatgpt.com'),
        visit('2026-04-10T18:00:00.000Z', 5_000, 'claude.ai')
      ]
    })
    // Pure visit days are not active days -> empty is true -> peakHour null.
    expect(zeroActiveWithVisits.empty).toBe(true)

    expect(
      computePeakHour(
        [
          visit('2026-04-10T09:00:00.000Z', 5_000),
          visit('2026-04-10T09:05:00.000Z', 5_000),
          visit('2026-04-10T18:00:00.000Z', 5_000)
        ],
        'UTC'
      )
    ).toBe(9)
  })
})

describe('computeWrap: topTools, busiestDay, tokens', () => {
  it('groups subdomains and legacy domains, drops zero-active tools, caps at 5, and ties alphabetically', () => {
    const events = [
      heartbeat('2026-05-01T10:00:00.000Z', 100_000, 'www.claude.ai'),
      heartbeat('2026-05-01T10:05:00.000Z', 100_000, 'anthropic.com'),
      heartbeat('2026-05-01T10:10:00.000Z', 50_000, 'chat.openai.com'),
      heartbeat('2026-05-01T10:20:00.000Z', 50_000, 'chatgpt.com'),
      heartbeat('2026-05-01T10:30:00.000Z', 20_000, 'grok.com'),
      heartbeat('2026-05-01T10:40:00.000Z', 10_000, 'cursor.sh'),
      heartbeat('2026-05-01T10:50:00.000Z', 5_000, 'v0.dev'),
      heartbeat('2026-05-01T11:00:00.000Z', 1_000, 'suno.com'),
      visit('2026-05-01T11:10:00.000Z', 9_999_999, 'gemini.google.com')
    ]
    const tools = computeTopTools(events)
    expect(tools).toHaveLength(5)
    expect(tools[0]).toEqual({
      name: 'Claude',
      company: 'Anthropic',
      activeMs: 200_000,
      share: 0.5952
    })
    expect(tools[1].name).toBe('ChatGPT')
    expect(tools[1].share).toBe(0.2976)
    expect(tools.map((t) => t.name)).toEqual([
      'Claude',
      'ChatGPT',
      'Grok',
      'Cursor',
      'v0'
    ])
    expect(tools.every((t) => t.name !== 'Gemini')).toBe(true)
  })

  it('returns null company for unmapped tool names without ever emitting an em dash', () => {
    const tools = computeTopTools([
      heartbeat('2026-05-01T10:00:00.000Z', 5_000, 'somebrand-newai.xyz')
    ])
    expect(tools[0].company).toBeNull()
    expect(JSON.stringify(tools)).not.toContain('\u2014')
  })

  it('breaks busiestDay ties by highest tokens then earliest date', () => {
    expect(
      computeBusiestDay([
        { date: '2026-05-01', activeMs: 100, tokens: 10 },
        { date: '2026-05-02', activeMs: 100, tokens: 20 },
        { date: '2026-05-03', activeMs: 100, tokens: 20 }
      ])
    ).toEqual({ date: '2026-05-02', activeMs: 100, tokens: 20 })
  })

  it('computes exact token and cost sums, rounding cost to 2 decimals, null when cost is 0', () => {
    const summary = computeTokensSummary([
      usageRow('2026-06-01', '9007199254740993', { cost_usd: '10.005' }),
      usageRow('2026-06-02', '7', { cost_usd: '0.01' })
    ])
    expect(summary?.total).toBe(9007199254741000)
    expect(summary?.costUsd).toBe(10.02)
    expect(computeTokensSummary([usageRow('2026-06-01', 100, { cost_usd: '0' })])?.costUsd).toBeNull()
    expect(computeTokensSummary([])).toBeNull()
  })

  it('cleans model strings (controls, trim, 80 char cap, case-insensitive per row) and ranks models and agents by active days then tokens then name', () => {
    const longName = 'a'.repeat(100)
    const summary = computeTokensSummary([
      usageRow('2026-06-01', 100, {
        models: [`  claude-opus\u0000  `, 'CLAUDE-OPUS', longName, '   '],
        agents: ['claude-code', 'codex', 'codex']
      }),
      usageRow('2026-06-02', 500, {
        models: ['gpt-5.2'],
        agents: ['codex']
      }),
      usageRow('2026-06-03', 900, {
        models: ['gpt-5.2'],
        agents: ['claude-code']
      })
    ])

    // claude-opus appears on 2 distinct dates (Jun 1 deduped), gpt-5.2 on 2 dates.
    // Tie-break by summed tokens: claude-opus has 100 (deduped within the row), gpt-5.2 has 500 + 900 = 1400.
    expect(summary?.topModel).toBe('gpt-5.2')
    // Both claude-code and codex appear on 2 dates; claude-code has 100 + 900 = 1000 vs codex 100 + 500 = 600.
    expect(summary?.topAgent).toBe('Claude Code')

    const tieAlpha = computeTokensSummary([
      usageRow('2026-06-01', 100, { models: ['zeta'], agents: ['zsh-agent'] }),
      usageRow('2026-06-02', 100, { models: ['alpha'], agents: ['alpha-agent'] })
    ])
    expect(tieAlpha?.topModel).toBe('alpha')
    expect(tieAlpha?.topAgent).toBe('Alpha Agent')

    const eighty = computeTokensSummary([
      usageRow('2026-06-01', 10, { models: [longName] })
    ])
    // Cleaned label is truncated to 80 chars.
    expect(eighty?.topModel).toHaveLength(80)
  })
})

describe('computeWrap: peakHour and personas', () => {
  it('extracts peakHour in local timezone with 22/23 night-owl and 5/9 early-bird boundaries, 24->0 safe', () => {
    expect(
      computePeakHour([heartbeat('2026-06-01T23:30:00.000Z', 10_000)], 'Asia/Tokyo')
    ).toBe(8) // 08:30 JST next day
    expect(
      computePeakHour([heartbeat('2026-06-01T15:30:00.000Z', 10_000)], 'Asia/Tokyo')
    ).toBe(0) // 00:30 JST next day (never 24)
  })

  const basePersonaInput = {
    empty: false,
    totals: { activeMs: 100 * 60_000, activeDays: 20, sessions: 10 },
    tokens: null as WrapData['tokens'],
    peakHour: 13 as number | null,
    topTools: [] as WrapData['topTools']
  }

  const personas: Array<{ id: WrapPersonaId | null; input: Parameters<typeof computePersona>[0] }> = [
    { id: null, input: { ...basePersonaInput, empty: true } },
    {
      id: 'newcomer',
      input: {
        ...basePersonaInput,
        totals: { activeMs: 100_000_000, activeDays: 6, sessions: 2 },
        tokens: { total: 60_000_000, costUsd: null, topModel: null, topAgent: null },
        peakHour: 23
      }
    },
    {
      id: 'token-burner',
      input: {
        ...basePersonaInput,
        tokens: { total: 50_000_000, costUsd: null, topModel: null, topAgent: null },
        peakHour: 23
      }
    },
    {
      id: 'night-owl',
      input: { ...basePersonaInput, peakHour: 22 }
    },
    {
      id: 'night-owl',
      input: { ...basePersonaInput, peakHour: 3 }
    },
    {
      id: 'early-bird',
      input: { ...basePersonaInput, peakHour: 5 }
    },
    {
      id: 'early-bird',
      input: { ...basePersonaInput, peakHour: 9 }
    },
    {
      id: 'marathoner',
      input: {
        ...basePersonaInput,
        totals: { activeMs: 3 * 20 * 60_000, activeDays: 20, sessions: 3 }
      }
    },
    {
      id: 'sprinter',
      input: {
        ...basePersonaInput,
        totals: { activeMs: 10 * 5 * 60_000, activeDays: 20, sessions: 10 }
      }
    },
    {
      id: 'loyalist',
      input: {
        ...basePersonaInput,
        topTools: [{ name: 'Claude', company: 'Anthropic', activeMs: 70, share: 0.7 }]
      }
    },
    {
      id: 'explorer',
      input: {
        ...basePersonaInput,
        topTools: [{ name: 'Claude', company: 'Anthropic', activeMs: 69, share: 0.69 }]
      }
    }
  ]

  it.each(personas.map((entry, idx) => ({ label: `${idx}:${entry.id}`, ...entry })))(
    'evaluates persona $label correctly',
    ({ id, input }) => {
      expect(computePersona(input)).toBe(id)
    }
  )

  it('respects boundary strictness for newcomer (7 days), token-burner (<50M), marathoner/sprinter, and priority order', () => {
    expect(
      computePersona({ ...basePersonaInput, totals: { activeMs: 20 * 60_000, activeDays: 7, sessions: 1 } })
    ).toBe('marathoner')
    expect(
      computePersona({
        ...basePersonaInput,
        tokens: { total: 49_999_999, costUsd: null, topModel: null, topAgent: null }
      })
    ).not.toBe('token-burner')
    expect(
      computePersona({
        ...basePersonaInput,
        peakHour: 13,
        totals: { activeMs: 20 * 60_000 * 10, activeDays: 10, sessions: 10 }
      })
    ).toBe('marathoner') // marathoner outranks sprinter
    expect(
      computePersona({
        ...basePersonaInput,
        peakHour: 8,
        tokens: { total: 50_000_000, costUsd: null, topModel: null, topAgent: null }
      })
    ).toBe('token-burner')
  })
})

describe('computeWrap: rank and seasons and user metadata', () => {
  it('populates rank for 2026 year wrap and computes percentile, and returns null when unranked or out of bounds', () => {
    const events = [heartbeat('2026-06-01T10:00:00.000Z', 60_000)]
    expect(assemble({ events, rankPosition: 10, rankOutOf: 200 }).rank).toEqual({
      position: 10,
      outOf: 200,
      percentile: 96 // ((200 - 10 + 1) / 200) * 100 = 95.5 -> 96
    })
    expect(assemble({ events, rankPosition: 1, rankOutOf: 1 }).rank?.percentile).toBe(100)
    expect(assemble({ events, rankPosition: null, rankOutOf: 200 }).rank).toBeNull()
    expect(assemble({ events, rankPosition: 0, rankOutOf: 200 }).rank).toBeNull()
    expect(assemble({ events, rankPosition: 201, rankOutOf: 200 }).rank).toBeNull()
  })

  it('returns rank null for non-year season ranges (e.g. Q2 2026) and uses kind/label in range', () => {
    const season: WrapRange = {
      kind: 'season',
      label: 'Season 1',
      start: '2026-04-01',
      end: '2026-06-30'
    }
    const wrap = assemble({
      range: season,
      events: [heartbeat('2026-03-31T23:00:00.000Z', 500_000), heartbeat('2026-04-01T10:00:00.000Z', 60_000)],
      rankPosition: 2,
      rankOutOf: 100
    })
    expect(wrap.range.kind).toBe('season')
    expect(wrap.range.label).toBe('Season 1')
    expect(wrap.range.start).toBe('2026-04-01')
    expect(wrap.range.end).toBe('2026-06-30')
    expect(wrap.rank).toBeNull()
    expect(wrap.totals.activeMs).toBe(60_000)
  })

  it('falls back username to User<id>, null fields to null, and resolves isPro from subscription_tier', () => {
    const wrap = assemble({
      user: userRow({
        twitter_username: null,
        twitter_name: '',
        twitter_profile_image: null,
        subscription_tier: 'pro'
      })
    })
    expect(wrap.user).toEqual({
      username: 'User42',
      displayName: null,
      avatarUrl: null,
      isPro: true
    })
  })
})

describe('computeWrap end-to-end with mock Supabase', () => {
  it('pages events_raw via keyset cursor and agent_usage_daily via range, resolves identity and timezone', async () => {
    const events: MockRow[] = []
    // 1,050 events across 2 pages to exercise keyset pagination.
    for (let i = 0; i < 1_050; i += 1) {
      events.push({
        id: i + 1,
        twitter_user_id: 42,
        user_id: 99,
        timestamp: new Date(Date.UTC(2026, 4, 10, 12, 0, 0) + i * 10_000).toISOString(),
        domain: 'claude.ai',
        active_ms: 5_000,
        total_ms: 5_000,
        visits: 0
      })
    }
    // An event before 2026-01-01 local Tokyo time (2025-12-31 19:00 JST) inside the UTC buffer: must be filtered out.
    events.push({
      id: 99_999,
      twitter_user_id: 42,
      timestamp: '2025-12-31T10:00:00.000Z',
      domain: 'claude.ai',
      active_ms: 999_999,
      total_ms: 999_999,
      visits: 0
    })

    const { supabase, calls } = createMockSupabase({
      users: [
        {
          id: 42,
          twitter_username: 'Birdabo',
          twitter_name: 'Bird',
          twitter_profile_image: 'https://img.example/b.png',
          subscription_tier: 'PRO',
          status: 'active',
          metadata: {}
        }
      ],
      events_raw: events,
      agent_usage_daily: [
        {
          user_id: 42,
          date: '2026-05-10',
          client_id: 'c1',
          total_tokens: '12345',
          cost_usd: '1.234',
          agents: ['claude-code'],
          models: ['claude-opus'],
          timezone: 'Asia/Tokyo',
          ingested_at: '2026-05-11T00:00:00.000Z'
        },
        {
          user_id: 42,
          date: '2025-10-01',
          client_id: 'c1',
          total_tokens: '999999999',
          cost_usd: '99',
          agents: ['claude-code'],
          models: ['old-model'],
          timezone: 'America/New_York',
          ingested_at: '2025-10-02T00:00:00.000Z'
        }
      ],
      leaderboard_ranks: Array.from({ length: 10 }, (_, i) => ({
        user_id: i === 3 ? 42 : 1000 + i,
        rank: i + 1
      }))
    })

    const wrap = await computeWrap(supabase, 42, WRAP_2026_RANGE, {
      nowMs: Date.parse('2026-12-31T12:00:00.000Z')
    })

    expect(wrap.user.username).toBe('Birdabo')
    expect(wrap.user.isPro).toBe(true)
    expect(wrap.range.timezone).toBe('Asia/Tokyo')
    expect(wrap.totals.activeMs).toBe(1_050 * 5_000)
    expect(wrap.tokens?.total).toBe(12_345)
    expect(wrap.tokens?.costUsd).toBe(1.23)
    expect(wrap.tokens?.topModel).toBe('claude-opus')
    expect(wrap.rank).toEqual({ position: 4, outOf: 10, percentile: 70 })
    expect(calls).toContainEqual({ table: 'events_raw', method: 'eq', args: ['twitter_user_id', 42] })
  })

  it('falls back timezone to UTC for invalid stored timezone and treats events as empty when identity column is null', async () => {
    const { supabase } = createMockSupabase({
      users: [
        {
          id: 7,
          twitter_username: 'seven',
          twitter_name: null,
          twitter_profile_image: null,
          subscription_tier: 'FREE'
        }
      ],
      events_raw: [
        {
          id: 1,
          twitter_user_id: 7,
          timestamp: '2026-05-10T12:00:00.000Z',
          domain: 'claude.ai',
          active_ms: 5_000,
          visits: 0
        }
      ],
      agent_usage_daily: [
        {
          user_id: 7,
          date: '2026-05-10',
          client_id: 'c1',
          total_tokens: '500',
          cost_usd: '0',
          agents: [],
          models: [],
          timezone: 'Mars/Olympus_Mons',
          ingested_at: '2026-05-11T00:00:00.000Z'
        }
      ]
    })

    const wrap = await computeWrap(supabase, 7, WRAP_2026_RANGE, {
      nowMs: Date.parse('2026-06-01T00:00:00.000Z')
    })
    expect(wrap.range.timezone).toBe('UTC')
    expect(wrap.tokens?.total).toBe(500)
    expect(wrap.totals.activeMs).toBe(5_000)

    identityMock.mockResolvedValue(null)
    resetEventsIdentityCache()
    const noIdentity = await computeWrap(supabase, 7, WRAP_2026_RANGE, {
      nowMs: Date.parse('2026-06-01T00:00:00.000Z')
    })
    expect(noIdentity.totals.activeMs).toBe(0)
    expect(noIdentity.topTools).toEqual([])
    expect(noIdentity.tokens?.total).toBe(500)
  })
})
