// Development-only sample wraps. Every state of the story can be previewed
// with ?fixture=heavy|light|cli|empty while the data API is unavailable.
// Builders are functions, and the one entry point returns null outside
// development, so none of this can reach a production visitor.

import type { WrapData, WrapDay } from './types'

export const WRAP_FIXTURE_IDS = ['heavy', 'light', 'cli', 'empty'] as const
export type WrapFixtureId = (typeof WRAP_FIXTURE_IDS)[number]

const HOUR_MS = 3_600_000
const DAY_MS = 86_400_000

/** Small deterministic generator: screenshots must not change between runs. */
function seeded(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

function calendarRange(start: string, end: string): string[] {
  const dates: string[] = []
  const last = Date.parse(`${end}T00:00:00Z`)
  for (let ms = Date.parse(`${start}T00:00:00Z`); ms <= last; ms += DAY_MS) {
    dates.push(new Date(ms).toISOString().slice(0, 10))
  }
  return dates
}

const isActive = (day: WrapDay) => day.activeMs > 0 || day.tokens > 0

/** The same tie-breaks the data layer uses: time, then tokens, then date. */
function busiest(daily: WrapDay[]): WrapDay | null {
  let best: WrapDay | null = null
  for (const day of daily) {
    if (
      !best ||
      day.activeMs > best.activeMs ||
      (day.activeMs === best.activeMs && day.tokens > best.tokens)
    ) {
      best = day
    }
  }
  return best ? { ...best } : null
}

function longestStreak(daily: WrapDay[]): WrapData['longestStreak'] {
  let best: WrapData['longestStreak'] = null
  let run: WrapDay[] = []
  for (const day of daily) {
    run = isActive(day) ? [...run, day] : []
    if (run.length > 0 && run.length >= (best?.days ?? 0)) {
      best = { days: run.length, start: run[0].date, end: run[run.length - 1].date }
    }
  }
  return best
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)

const RANGE = {
  kind: 'year',
  label: '2026',
  start: '2026-01-01',
  end: '2026-12-31',
  timezone: 'Asia/Manila'
} as const

function heavy(): WrapData {
  const random = seeded(26)
  const dates = calendarRange('2026-07-15', '2026-12-31')
  const daily = dates.map((date, i): WrapDay => {
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay()
    const weekend = weekday === 0 || weekday === 6
    const inStreak = i >= 78 && i < 109
    const resting = i !== 0 && !inStreak && random() < (weekend ? 0.42 : 0.12)
    if (resting) return { date, activeMs: 0, tokens: 0 }
    const season = 0.55 + 0.45 * Math.sin((i / dates.length) * Math.PI * 1.15)
    const hours = (0.4 + random() * 5.2) * season * (weekend ? 0.6 : 1)
    return {
      date,
      activeMs: Math.round(hours * HOUR_MS),
      tokens: Math.round((2 + random() ** 2 * 26) * season * 1_000_000)
    }
  })
  const peak = daily.find((day) => day.date === '2026-10-08')
  if (peak) {
    peak.activeMs = Math.round(9.4 * HOUR_MS)
    peak.tokens = 61_204_118
  }

  const activeMs = sum(daily.map((day) => day.activeMs))
  const shares: Array<[string, string | null, number]> = [
    ['Claude', 'Anthropic', 0.4612],
    ['Cursor', 'Anysphere', 0.2438],
    ['ChatGPT', 'OpenAI', 0.1504],
    ['Perplexity', 'Perplexity', 0.0721],
    ['v0', 'Vercel', 0.0386]
  ]

  return {
    version: 1,
    user: { username: 'birdabo', displayName: 'Bird', avatarUrl: null, isPro: true },
    range: { ...RANGE, trackedSince: '2026-07-15' },
    totals: {
      activeMs,
      activeDays: daily.filter(isActive).length,
      sessions: 1_204,
      visits: 8_931
    },
    topTools: shares.map(([name, company, share]) => ({
      name,
      company,
      activeMs: Math.round(activeMs * share),
      share
    })),
    busiestDay: busiest(daily),
    longestStreak: longestStreak(daily),
    peakHour: 23,
    tokens: {
      total: sum(daily.map((day) => day.tokens)),
      costUsd: 2_913.48,
      topModel: 'claude-opus-4-5',
      topAgent: 'claude-code'
    },
    rank: { position: 42, outOf: 1_308, percentile: 97 },
    daily,
    // 50M tokens or more outranks the late peak hour in the persona rules.
    persona: 'token-burner',
    empty: false
  }
}

function light(): WrapData {
  const activeByDate: Record<string, number> = {
    '2026-12-19': 1.1,
    '2026-12-20': 0.45,
    '2026-12-23': 2.3,
    '2026-12-29': 0.8
  }
  const daily = calendarRange('2026-12-19', '2026-12-31').map(
    (date): WrapDay => ({
      date,
      activeMs: Math.round((activeByDate[date] ?? 0) * HOUR_MS),
      tokens: 0
    })
  )
  const activeMs = sum(daily.map((day) => day.activeMs))
  return {
    version: 1,
    user: { username: 'quietdev', displayName: null, avatarUrl: null, isPro: false },
    range: { ...RANGE, trackedSince: '2026-12-19' },
    totals: { activeMs, activeDays: 4, sessions: 11, visits: 38 },
    topTools: [
      { name: 'ChatGPT', company: 'OpenAI', activeMs: Math.round(activeMs * 0.72), share: 0.72 },
      { name: 'Gemini', company: 'Google', activeMs: Math.round(activeMs * 0.28), share: 0.28 }
    ],
    busiestDay: busiest(daily),
    longestStreak: longestStreak(daily),
    peakHour: 15,
    tokens: null,
    rank: { position: 1_117, outOf: 1_308, percentile: 15 },
    daily,
    persona: 'newcomer',
    empty: false
  }
}

function cli(): WrapData {
  const random = seeded(7)
  const daily = calendarRange('2026-09-02', '2026-12-31').map((date, i): WrapDay => {
    const active = i === 0 || random() > 0.38
    return {
      date,
      activeMs: 0,
      tokens: active ? Math.round((1 + random() ** 3 * 44) * 1_000_000) : 0
    }
  })
  return {
    version: 1,
    user: { username: 'tty_only', displayName: 'Terminal Person', avatarUrl: null, isPro: false },
    range: { ...RANGE, timezone: 'UTC', trackedSince: '2026-09-02' },
    totals: { activeMs: 0, activeDays: daily.filter(isActive).length, sessions: 0, visits: 0 },
    topTools: [],
    busiestDay: busiest(daily),
    longestStreak: longestStreak(daily),
    peakHour: null,
    tokens: {
      total: sum(daily.map((day) => day.tokens)),
      costUsd: null,
      topModel: 'gpt-5.2-codex',
      topAgent: 'codex'
    },
    rank: null,
    daily,
    persona: 'token-burner',
    empty: false
  }
}

function empty(): WrapData {
  return {
    version: 1,
    user: { username: 'justarrived', displayName: null, avatarUrl: null, isPro: false },
    range: { ...RANGE, timezone: 'UTC', trackedSince: null },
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
  }
}

const BUILDERS: Record<WrapFixtureId, () => WrapData> = { heavy, light, cli, empty }

export function parseFixtureId(value: string | null | undefined): WrapFixtureId | null {
  return WRAP_FIXTURE_IDS.find((id) => id === value) ?? null
}

/** The sample wrap for `id`, or null anywhere but a development server. */
export function devFixture(id: WrapFixtureId): WrapData | null {
  if (process.env.NODE_ENV !== 'development') return null
  return BUILDERS[id]()
}
