// The day field: one mark per tracked day, and the arrangements those same
// marks take through the story. Pure geometry. DayField.tsx animates between
// arrangements; ringSvg() draws the static ring for the unfurl from the same
// numbers.

import type { WrapData, WrapDay } from '@/lib/wrapped/types'

export type FieldKind = 'ring' | 'skyline' | 'calendar' | 'wave' | 'line'

export interface Rect {
  left: number
  top: number
  width: number
  height: number
}

/** A mark: its center, size, turn and strength. */
export interface Pose {
  cx: number
  cy: number
  w: number
  h: number
  rotation: number
  opacity: number
}

export interface FieldLabel {
  text: string
  x: number
  y: number
  align: 'start' | 'center' | 'end'
}

export interface Arrangement {
  poses: Pose[]
  labels: FieldLabel[]
}

export interface FieldDay {
  date: string
  /** Shares of the best day, 0 to 1. */
  time: number
  tokens: number
  /** The stronger of the two: how much of a day it was. */
  energy: number
  active: boolean
  busiest: boolean
}

export function buildField(data: Pick<WrapData, 'daily' | 'busiestDay'>): FieldDay[] {
  const peak = (read: (day: WrapDay) => number) => Math.max(1, ...data.daily.map(read))
  const maxTime = peak((day) => day.activeMs)
  const maxTokens = peak((day) => day.tokens)
  return data.daily.map((day) => {
    const time = day.activeMs / maxTime
    const tokens = day.tokens / maxTokens
    return {
      date: day.date,
      time,
      tokens,
      energy: Math.max(time, tokens),
      active: day.activeMs > 0 || day.tokens > 0,
      busiest: day.date === data.busiestDay?.date
    }
  })
}

const QUIET_OPACITY = 0.55
const LABEL_BAND = 26
const MIN_LABEL_GAP = 40
const MAX_STEP = 28

const MONTH = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' })
const monthOf = (date: string) => MONTH.format(new Date(`${date}T00:00:00Z`))
/** Monday is 0. */
const weekdayOf = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7

/** Where months begin, thinned until no two names can touch. */
function monthStarts(days: FieldDay[], position: (index: number) => number, gap: number) {
  const starts = days.flatMap((day, i) =>
    i === 0 || day.date.endsWith('-01') ? [{ text: monthOf(day.date), at: position(i) }] : []
  )
  // A few leftover days at the start give way to the first whole month.
  if (starts.length > 1 && starts[1].at - starts[0].at < gap && !days[0].date.endsWith('-01')) {
    starts.shift()
  }
  let last = -Infinity
  return starts.filter(({ at }) => {
    if (at - last < gap) return false
    last = at
    return true
  })
}

function columns(count: number, width: number) {
  const step = Math.min(width / Math.max(1, count), MAX_STEP)
  return { step, bar: Math.max(0.75, step * 0.62) }
}

function skyline(days: FieldDay[], rect: Rect): Arrangement {
  const { step, bar } = columns(days.length, rect.width)
  const floor = rect.top + rect.height - LABEL_BAND
  const room = Math.max(8, rect.height - LABEL_BAND)
  const byTime = days.some((day) => day.time > 0)
  const cx = (i: number) => rect.left + step * (i + 0.5)
  return {
    poses: days.map((day, i) => {
      const value = byTime ? day.time : day.tokens
      const h = value > 0 ? Math.max(4, value * room) : 2
      return {
        cx: cx(i),
        cy: floor - h / 2,
        w: bar,
        h,
        rotation: 0,
        opacity: day.active ? 1 : QUIET_OPACITY
      }
    }),
    labels: monthStarts(days, (i) => cx(i) - bar / 2, MIN_LABEL_GAP).map(({ text, at }) => ({
      text,
      x: at,
      y: floor + 6,
      align: 'start'
    }))
  }
}

function wave(days: FieldDay[], rect: Rect): Arrangement {
  const { step, bar } = columns(days.length, rect.width)
  const middle = rect.top + rect.height / 2
  return {
    poses: days.map((day, i) => ({
      cx: rect.left + step * (i + 0.5),
      cy: middle,
      w: bar,
      h: day.tokens > 0 ? Math.max(4, day.tokens * rect.height) : 2,
      rotation: 0,
      opacity: day.tokens > 0 ? 1 : QUIET_OPACITY
    })),
    labels: []
  }
}

function line(days: FieldDay[], rect: Rect): Arrangement {
  const step = rect.width / Math.max(1, days.length)
  const middle = rect.top + rect.height / 2
  return {
    poses: days.map((day, i) => ({
      cx: rect.left + step * (i + 0.5),
      cy: middle,
      w: Math.min(6, Math.max(0.75, step * 0.5)),
      h: Math.min(6, rect.height),
      rotation: 0,
      opacity: day.active ? 0.8 : QUIET_OPACITY
    })),
    labels: []
  }
}

/** Four steps of strength, the way the dashboard's punch card grades days. */
function strength(energy: number): number {
  if (energy < 0.12) return 0.34
  if (energy < 0.3) return 0.54
  if (energy < 0.55) return 0.76
  return 1
}

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const GUTTER = 40

/** Weeks run across a wide space and down a tall one. */
function calendar(days: FieldDay[], rect: Rect): Arrangement {
  if (days.length === 0) return { poses: [], labels: [] }
  const offset = weekdayOf(days[0].date)
  const weeks = Math.ceil((offset + days.length) / 7)
  const tall = rect.height > rect.width * 0.9
  const left = rect.left + GUTTER
  const width = rect.width - GUTTER
  const height = rect.height - LABEL_BAND

  const cellW = tall ? Math.min(width / 7, 52) : Math.min(width / weeks, height / 7, 42)
  const cellH = tall ? Math.min(height / weeks, 44) : cellW
  // Across, the grid is shallower than its space, so it sits in the middle.
  const band = tall ? rect.top : rect.top + Math.max(0, (height - cellH * 7) / 2)
  const top = band + LABEL_BAND
  const gap = Math.max(1.5, Math.min(cellW, cellH) * 0.16)

  const slot = (i: number) => {
    const week = Math.floor((offset + i) / 7)
    const weekday = (offset + i) % 7
    return tall ? { col: weekday, row: week } : { col: week, row: weekday }
  }

  const poses = days.map((day, i) => {
    const { col, row } = slot(i)
    return {
      cx: left + (col + 0.5) * cellW,
      cy: top + (row + 0.5) * cellH,
      w: cellW - gap,
      h: cellH - gap,
      rotation: 0,
      opacity: day.busiest ? 1 : day.active ? strength(day.energy) : QUIET_OPACITY
    }
  })

  const months = tall
    ? monthStarts(days, (i) => top + slot(i).row * cellH, 20).map(
        ({ text, at }): FieldLabel => ({ text, x: rect.left, y: at + cellH / 2 - 10, align: 'start' })
      )
    : monthStarts(days, (i) => left + slot(i).col * cellW, MIN_LABEL_GAP).map(
        ({ text, at }): FieldLabel => ({ text, x: at, y: band, align: 'start' })
      )

  const weekdays = DAY_NAMES.flatMap((name, i): FieldLabel[] => {
    if (tall) {
      return [{ text: name[0], x: left + (i + 0.5) * cellW, y: rect.top, align: 'center' }]
    }
    if (i % 2 === 1 || i === 6 || cellH < 12) return []
    return [{ text: name, x: rect.left, y: top + (i + 0.5) * cellH - 10, align: 'start' }]
  })

  return { poses, labels: [...months, ...weekdays] }
}

/** Where the ring's inner edge sits, as a share of its full size. */
export const RING_INNER = 0.27
/** Degrees left open at the top, so the year has a start and an end. */
const RING_GAP = 9

function ring(days: FieldDay[], rect: Rect): Arrangement {
  const size = Math.min(rect.width, rect.height)
  const cx = rect.left + rect.width / 2
  const cy = rect.top + rect.height / 2
  const inner = size * RING_INNER
  const room = size / 2 - inner
  const turn = (360 - RING_GAP) / Math.max(1, days.length)
  const w = Math.min(size * 0.02, Math.max(1.2, ((2 * Math.PI * inner) / days.length) * 0.58))
  return {
    poses: days.map((day, i) => {
      const angle = RING_GAP / 2 + turn * (i + 0.5)
      const h = day.active ? Math.max(room * 0.08, day.energy * room) : room * 0.035
      const reach = inner + h / 2
      const radians = (angle * Math.PI) / 180
      return {
        cx: cx + Math.sin(radians) * reach,
        cy: cy - Math.cos(radians) * reach,
        w,
        h,
        rotation: angle,
        opacity: day.active ? 1 : QUIET_OPACITY
      }
    }),
    labels: []
  }
}

export function arrange(kind: FieldKind, days: FieldDay[], rect: Rect): Arrangement {
  switch (kind) {
    case 'ring':
      return ring(days, rect)
    case 'skyline':
      return skyline(days, rect)
    case 'calendar':
      return calendar(days, rect)
    case 'wave':
      return wave(days, rect)
    case 'line':
      return line(days, rect)
    default: {
      const exhaustive: never = kind
      return exhaustive
    }
  }
}

export interface RingInk {
  active: string
  busiest: string
  quiet: string
}

/** The ring as a standalone image, for surfaces that cannot animate. */
export function ringSvg(days: FieldDay[], size: number, ink: RingInk): string {
  const { poses } = arrange('ring', days, { left: 0, top: 0, width: size, height: size })
  const n = (value: number) => value.toFixed(2)
  const marks = poses
    .map((pose, i) => {
      const fill = days[i].busiest ? ink.busiest : days[i].active ? ink.active : ink.quiet
      return `<rect x="${n(pose.cx - pose.w / 2)}" y="${n(pose.cy - pose.h / 2)}" width="${n(pose.w)}" height="${n(pose.h)}" fill="${fill}" fill-opacity="${n(pose.opacity)}" transform="rotate(${n(pose.rotation)} ${n(pose.cx)} ${n(pose.cy)})"/>`
    })
    .join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${marks}</svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}
