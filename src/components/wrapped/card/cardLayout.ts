// Where everything on the share card goes, in card pixels. One set of rules
// for all four sizes: rows that have nothing to show give their height to the
// ones that do, and the landscape size deals the same rows into two columns.

import type { CardModel } from './cardModel'

export type CardSizeId = 'post' | 'square' | 'story' | 'x'

export interface CardSize {
  id: CardSizeId
  name: string
  width: number
  height: number
}

export const CARD_SIZES: Record<CardSizeId, CardSize> = {
  post: { id: 'post', name: 'Post', width: 1080, height: 1350 },
  square: { id: 'square', name: 'Square', width: 1080, height: 1080 },
  story: { id: 'story', name: 'Story', width: 1080, height: 1920 },
  x: { id: 'x', name: 'X', width: 1600, height: 900 }
}
export const CARD_SIZE_IDS: CardSizeId[] = ['post', 'square', 'story', 'x']

export interface Box {
  left: number
  top: number
  width: number
  height: number
}

export type CardPart =
  | 'header'
  | 'lead'
  | 'streak'
  | 'month'
  | 'weekday'
  | 'extra'
  | 'tools'
  | 'persona'
  | 'days'
  | 'footer'

type RowId = 'big' | 'stats' | 'tools' | 'persona' | 'days'

interface Spec {
  inset: number
  /** Clear space above and below. Stories keep out from under the app's UI. */
  top: number
  bottom: number
  gap: number
  header: number
  footer: number
  persona: number
  /** How the remaining height is shared. */
  weights: Record<Exclude<RowId, 'persona'>, number>
  /** Label size; everything small is set from it. */
  label: number
  pad: number
  /** Where the outlined year starts, and its size. */
  year: { top: number; size: number }
}

export const CARD_SPECS: Record<CardSizeId, Spec> = {
  post: {
    inset: 48,
    top: 48,
    bottom: 40,
    gap: 16,
    header: 112,
    footer: 48,
    persona: 92,
    weights: { big: 312, stats: 222, tools: 222, days: 132 },
    label: 24,
    pad: 28,
    year: { top: -56, size: 440 }
  },
  square: {
    inset: 40,
    top: 36,
    bottom: 28,
    gap: 12,
    header: 88,
    footer: 40,
    persona: 72,
    weights: { big: 236, stats: 184, tools: 190, days: 96 },
    label: 22,
    pad: 22,
    year: { top: -70, size: 440 }
  },
  story: {
    inset: 48,
    top: 220,
    bottom: 150,
    gap: 18,
    header: 124,
    footer: 52,
    persona: 104,
    weights: { big: 380, stats: 262, tools: 250, days: 170 },
    label: 26,
    pad: 32,
    year: { top: -20, size: 440 }
  },
  x: {
    inset: 48,
    top: 40,
    bottom: 32,
    gap: 16,
    header: 104,
    footer: 44,
    persona: 92,
    // Tools ends level with the big row beside it.
    weights: { big: 300, stats: 236, tools: 354, days: 170 },
    label: 24,
    pad: 26,
    year: { top: -150, size: 650 }
  }
}

const LEAD_SHARE = 0.62
const LEFT_COLUMN = 0.58

export type CardBoxes = Partial<Record<CardPart, Box>> & { header: Box; footer: Box }

export function layoutCard(size: CardSize, card: CardModel): CardBoxes {
  const spec = CARD_SPECS[size.id]
  const { gap } = spec
  const width = size.width - spec.inset * 2
  const bodyTop = spec.top + spec.header + gap
  const footerTop = size.height - spec.bottom - spec.footer
  const body = footerTop - gap - bodyTop

  const boxes: CardBoxes = {
    header: { left: spec.inset, top: spec.top, width, height: spec.header },
    footer: { left: spec.inset, top: footerTop, width, height: spec.footer }
  }

  const across = (parts: Array<[CardPart, number]>, row: Box) => {
    const room = row.width - gap * (parts.length - 1)
    const whole = parts.reduce((sum, [, share]) => sum + share, 0)
    let left = row.left
    for (const [part, share] of parts) {
      const partWidth = (room * share) / whole
      boxes[part] = { left, top: row.top, width: partWidth, height: row.height }
      left += partWidth + gap
    }
  }

  const place = (row: RowId, box: Box) => {
    switch (row) {
      case 'big':
        return across(
          card.streak ? [['lead', LEAD_SHARE], ['streak', 1 - LEAD_SHARE]] : [['lead', 1]],
          box
        )
      case 'stats':
        return across(card.stats.map((stat): [CardPart, number] => [stat.slot, 1]), box)
      case 'tools':
      case 'persona':
      case 'days':
        boxes[row] = box
        return
      default: {
        const exhaustive: never = row
        return exhaustive
      }
    }
  }

  const stack = (rows: RowId[], left: number, columnWidth: number) => {
    if (rows.length === 0) return
    const fixed = rows.includes('persona') ? spec.persona : 0
    const room = body - gap * (rows.length - 1) - fixed
    const weigh = (row: RowId) => (row === 'persona' ? 0 : spec.weights[row])
    const whole = rows.reduce((sum, row) => sum + weigh(row), 0)
    let top = bodyTop
    for (const row of rows) {
      const height = row === 'persona' ? spec.persona : (room * weigh(row)) / whole
      place(row, { left, top, width: columnWidth, height })
      top += height + gap
    }
  }

  const numbers: RowId[] = card.stats.length > 0 ? ['big', 'stats'] : ['big']
  const rest: RowId[] = []
  if (card.tools || card.stack.length > 0) rest.push('tools')
  if (card.persona) rest.push('persona')
  if (card.days.length > 0) rest.push('days')

  if (size.id === 'x' && rest.length > 0) {
    const left = Math.round((width - gap) * LEFT_COLUMN)
    stack(numbers, spec.inset, left)
    stack(rest, spec.inset + left + gap, width - gap - left)
  } else {
    stack([...numbers, ...rest], spec.inset, width)
  }
  return boxes
}

/** Width of a line of the display face at 1em, tracking included. Measured from
 *  the font and rounded up, so fitted text never touches its edge. */
export function displayWidth(text: string): number {
  return [...text].reduce((sum, char) => {
    if (/[.,:'ijlI ]/.test(char)) return sum + 0.26
    if (/[1frt-]/.test(char)) return sum + 0.42
    if (/[mwMW%]/.test(char)) return sum + 0.86
    return sum + (char.charCodeAt(0) < 128 ? 0.61 : 1)
  }, 0)
}

/** The largest size at which `text` fits the space, up to `max`. */
export const fitText = (text: string, width: number, max: number) =>
  Math.floor(Math.min(max, width / Math.max(0.5, displayWidth(text))))

export interface PixelGrid {
  rows: number
  columns: number
  cell: { width: number; height: number }
}

/** Rows and columns that give `count` pixels the squarest shape that still
 *  runs the full width. */
export function pixelGrid(count: number, width: number, height: number): PixelGrid {
  let choice: PixelGrid | null = null
  let error = Infinity
  for (let rows = 1; rows <= 7; rows++) {
    const columns = Math.ceil(count / rows)
    const cellWidth = width / Math.max(1, columns)
    const cell = { width: cellWidth, height: Math.min(cellWidth, height / rows) }
    // Penalise both flat pixels and height left empty.
    const off = cellWidth / cell.height - 1 + (1 - (cell.height * rows) / height)
    if (off < error) {
      error = off
      choice = { rows, columns, cell }
    }
  }
  return choice ?? { rows: 1, columns: 1, cell: { width, height } }
}
