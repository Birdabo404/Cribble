// The four looks of the share card. Colors are named once per theme, then
// given jobs: which tile wears which one is fixed, so a card always looks
// composed. cardThemes.test.ts measures every text pair.

export type CardThemeId = 'cobalt' | 'ember' | 'forest' | 'paper'
export type TileSlot = 'lead' | 'streak' | 'month' | 'weekday' | 'extra' | 'tools' | 'days'

export interface TilePaint {
  fill: string
  ink: string
}

export interface CardTheme {
  id: CardThemeId
  name: string
  ground: string
  /** Text straight on the ground. */
  groundInk: string
  /** The outlined "2026" behind the tiles. */
  outline: string
  tiles: Record<TileSlot, TilePaint>
  /** One per tool, biggest first. Sits on the tools tile. */
  segments: [string, string, string, string, string]
  /** Tool time outside the top five. */
  segmentRest: string
  heatLow: string
  heatHigh: string
}

const CREAM = '#FBF0DC'
const LAVENDER = '#CDBBFF'
const PINK = '#FF5FA2'
const INK_ON_LIGHT = '#16120E'
const INK_ON_DARK = '#FFFFFF'

const light = (fill: string): TilePaint => ({ fill, ink: INK_ON_LIGHT })
const dark = (fill: string): TilePaint => ({ fill, ink: INK_ON_DARK })

function cobalt(): CardTheme {
  const ground = '#1F3FE0'
  const orange = '#FF8A2B'
  const black = '#15120F'
  return {
    id: 'cobalt',
    name: 'Cobalt',
    ground,
    groundInk: INK_ON_DARK,
    outline: '#142CA8',
    tiles: {
      lead: light(PINK),
      streak: light(CREAM),
      month: light(LAVENDER),
      weekday: light(orange),
      extra: dark(black),
      tools: light(CREAM),
      days: dark(black)
    },
    segments: [ground, PINK, orange, black, LAVENDER],
    segmentRest: '#D9CCB4',
    heatLow: '#3A342E',
    heatHigh: PINK
  }
}

function ember(): CardTheme {
  const orange = '#FF6A1A'
  const lime = '#D2FF3C'
  const graphite = '#36312C'
  return {
    id: 'ember',
    name: 'Ember',
    ground: '#14110E',
    groundInk: INK_ON_DARK,
    // Nothing darker would show on near-black, so this one steps up.
    outline: '#3A332C',
    tiles: {
      lead: light(orange),
      streak: light(CREAM),
      month: light(lime),
      weekday: light(PINK),
      extra: dark(graphite),
      tools: light(CREAM),
      days: dark(graphite)
    },
    segments: [orange, graphite, PINK, '#8FB800', '#B9A98C'],
    segmentRest: '#DDD0B8',
    heatLow: '#57504A',
    heatHigh: orange
  }
}

function forest(): CardTheme {
  const ground = '#0E4A33'
  const mint = '#A6F0C6'
  const coral = '#FF7F6A'
  const butter = '#FFD764'
  const black = '#101511'
  return {
    id: 'forest',
    name: 'Forest',
    ground,
    groundInk: INK_ON_DARK,
    outline: '#083021',
    tiles: {
      lead: light(mint),
      streak: light(CREAM),
      month: light(coral),
      weekday: light(butter),
      extra: dark(black),
      tools: light(CREAM),
      days: dark(black)
    },
    segments: [ground, coral, butter, black, '#5CC48E'],
    segmentRest: '#D9CCB4',
    heatLow: '#2E3A32',
    heatHigh: mint
  }
}

function paper(): CardTheme {
  const blue = '#1F3FE0'
  const tomato = '#F4553A'
  const butter = '#FFD45C'
  const black = '#16130F'
  return {
    id: 'paper',
    name: 'Paper',
    ground: '#F5E9D2',
    groundInk: INK_ON_LIGHT,
    outline: '#D8C6A2',
    tiles: {
      lead: dark(blue),
      streak: light(butter),
      month: light(tomato),
      weekday: light(LAVENDER),
      extra: dark(black),
      tools: dark(black),
      days: light(LAVENDER)
    },
    segments: [butter, tomato, LAVENDER, '#6F86FF', CREAM],
    segmentRest: '#4A433B',
    heatLow: '#B09CE6',
    heatHigh: blue
  }
}

export const CARD_THEMES: Record<CardThemeId, CardTheme> = {
  cobalt: cobalt(),
  ember: ember(),
  forest: forest(),
  paper: paper()
}
export const CARD_THEME_IDS: CardThemeId[] = ['cobalt', 'ember', 'forest', 'paper']

const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))

/** "r g b", the form the site's own tokens take. */
export const triplet = (hex: string) => channels(hex).join(' ')

export function mix(from: string, to: string, share: number): string {
  const b = channels(to)
  return `rgb(${channels(from)
    .map((value, i) => Math.round(value + (b[i] - value) * share))
    .join(', ')})`
}
