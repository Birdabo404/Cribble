import { describe, expect, it } from 'vitest'
import type { WrapDay } from '@/lib/wrapped/types'
import { arrange, buildField, ringSvg, type FieldKind, type Rect } from './fieldLayout'

const KINDS: FieldKind[] = ['ring', 'skyline', 'calendar', 'wave', 'line']
const PHONE: Rect = { left: 20, top: 300, width: 350, height: 460 }
const DESKTOP: Rect = { left: 600, top: 280, width: 680, height: 340 }

const daysFrom = (start: string, count: number): WrapDay[] =>
  Array.from({ length: count }, (_, i) => ({
    date: new Date(Date.parse(`${start}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10),
    activeMs: i % 5 === 0 ? 0 : (i + 1) * 60_000,
    tokens: i % 3 === 0 ? 0 : (i + 1) * 1_000
  }))

const field = (daily: WrapDay[]) => buildField({ daily, busiestDay: daily.at(-1) ?? null })

describe('buildField', () => {
  it('scales every day against the best one and marks the busiest', () => {
    const days = field(daysFrom('2026-10-01', 10))
    expect(Math.max(...days.map((day) => day.time))).toBe(1)
    expect(Math.max(...days.map((day) => day.tokens))).toBe(1)
    expect(days.filter((day) => day.busiest).map((day) => day.date)).toEqual(['2026-10-10'])
    // Day one has neither time nor tokens.
    expect(days[0]).toMatchObject({ active: false, energy: 0 })
  })
})

describe('arrange', () => {
  it.each(KINDS)('%s places one finite mark per day, for any number of days', (kind) => {
    for (const count of [0, 1, 13, 170, 366]) {
      for (const rect of [PHONE, DESKTOP]) {
        const { poses } = arrange(kind, field(daysFrom('2026-01-01', count)), rect)
        expect(poses).toHaveLength(count)
        for (const pose of poses) {
          expect(Object.values(pose).every(Number.isFinite)).toBe(true)
          expect(pose.w).toBeGreaterThan(0)
          expect(pose.h).toBeGreaterThan(0)
          expect(pose.cx).toBeGreaterThanOrEqual(rect.left)
          expect(pose.cx).toBeLessThanOrEqual(rect.left + rect.width)
          expect(pose.cy).toBeGreaterThanOrEqual(rect.top)
          expect(pose.cy).toBeLessThanOrEqual(rect.top + rect.height)
        }
      }
    }
  })

  it('never lets neighbouring bars fuse', () => {
    for (const kind of ['skyline', 'wave', 'line'] as const) {
      const { poses } = arrange(kind, field(daysFrom('2026-01-01', 365)), PHONE)
      expect(poses[0].w).toBeLessThan(poses[1].cx - poses[0].cx)
    }
  })

  it('puts Mondays first and starts a new week after Sunday', () => {
    // Dec 19, 2026 is a Saturday.
    const { poses } = arrange('calendar', field(daysFrom('2026-12-19', 3)), PHONE)
    const [saturday, sunday, monday] = poses
    expect(sunday.cy).toBe(saturday.cy)
    expect(monday.cy).toBeGreaterThan(sunday.cy)
    expect(monday.cx).toBeLessThan(saturday.cx)
  })

  it('thins month names instead of overlapping or losing them', () => {
    const { labels } = arrange('skyline', field(daysFrom('2026-01-01', 365)), PHONE)
    expect(labels.length).toBeGreaterThanOrEqual(5)
    labels.slice(1).forEach((label, i) => {
      expect(label.x - labels[i].x).toBeGreaterThanOrEqual(40)
    })
  })

  it('uses tokens for the skyline when there is no browser time', () => {
    const daily = daysFrom('2026-10-01', 8).map((day) => ({ ...day, activeMs: 0 }))
    const heights = arrange('skyline', field(daily), PHONE).poses.map((pose) => pose.h)
    expect(Math.max(...heights)).toBeGreaterThan(100)
  })
})

describe('ringSvg', () => {
  it('draws one mark per day and gives the busiest its own ink', () => {
    const svg = decodeURIComponent(
      ringSvg(field(daysFrom('2026-10-01', 30)), 400, { active: 'A', busiest: 'B', quiet: 'C' })
    )
    expect(svg.match(/<rect/g)).toHaveLength(30)
    expect(svg.match(/fill="B"/g)).toHaveLength(1)
  })
})
