// Wraps for the tests in this folder. Not imported by the app.

import type { WrapData } from '@/lib/wrapped/types'

export function sampleWrap(patch: Partial<WrapData> = {}): WrapData {
  return {
    version: 1,
    user: { username: 'birdabo', displayName: null, avatarUrl: null, isPro: false },
    range: {
      kind: 'year',
      label: '2026',
      start: '2026-01-01',
      end: '2026-12-31',
      timezone: 'UTC',
      trackedSince: '2026-07-15'
    },
    totals: { activeMs: 412 * 3_600_000, activeDays: 139, sessions: 1_204, visits: 8_931 },
    topTools: [{ name: 'Claude', company: 'Anthropic', activeMs: 190 * 3_600_000, share: 0.46 }],
    busiestDay: { date: '2026-10-08', activeMs: 9 * 3_600_000, tokens: 61_000_000 },
    longestStreak: { days: 42, start: '2026-09-27', end: '2026-11-07' },
    peakHour: 23,
    tokens: {
      total: 1_240_000_000,
      costUsd: 2_913,
      topModel: 'claude-opus-4-5',
      topAgent: 'claude-code'
    },
    rank: { position: 42, outOf: 1_308, percentile: 97 },
    daily: [{ date: '2026-10-08', activeMs: 9 * 3_600_000, tokens: 61_000_000 }],
    persona: 'token-burner',
    empty: false,
    ...patch
  }
}

/** Someone who only ever used the CLI. */
export const tokenOnlyWrap = () =>
  sampleWrap({
    range: { ...sampleWrap().range, trackedSince: '2026-09-02' },
    totals: { activeMs: 0, activeDays: 79, sessions: 0, visits: 0 },
    topTools: [],
    busiestDay: { date: '2026-11-04', activeMs: 0, tokens: 44_300_000 },
    longestStreak: { days: 15, start: '2026-11-06', end: '2026-11-20' },
    peakHour: null,
    tokens: { total: 1_090_000_000, costUsd: null, topModel: null, topAgent: null },
    rank: null,
    daily: [{ date: '2026-11-04', activeMs: 0, tokens: 44_300_000 }]
  })
