import { describe, expect, it } from 'vitest'
import { CARD_THEMES, CARD_THEME_IDS } from './cardThemes'

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5]
    .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (light + 0.05) / (dark + 0.05)
}

describe.each(CARD_THEME_IDS)('the %s card', (id) => {
  const theme = CARD_THEMES[id]

  it('keeps every label readable on its tile', () => {
    for (const { fill, ink } of Object.values(theme.tiles)) {
      expect(contrast(fill, ink)).toBeGreaterThanOrEqual(4.5)
    }
    expect(contrast(theme.ground, theme.groundInk)).toBeGreaterThanOrEqual(4.5)
  })

  it('gives every tool its own color', () => {
    const colors = [...theme.segments, theme.segmentRest]
    expect(new Set(colors).size).toBe(colors.length)
    expect(colors).not.toContain(theme.tiles.tools.fill)
  })

  it('keeps the best day apart from a quiet one', () => {
    expect(contrast(theme.heatLow, theme.heatHigh)).toBeGreaterThan(2.5)
  })
})
