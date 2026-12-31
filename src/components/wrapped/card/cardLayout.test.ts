import { describe, expect, it } from 'vitest'
import { sampleWrap, tokenOnlyWrap } from '../testWraps'
import { buildCard } from './cardModel'
import { CARD_SIZES, CARD_SIZE_IDS, fitText, displayWidth, layoutCard, pixelGrid } from './cardLayout'

const cards = {
  full: buildCard(sampleWrap()),
  tokens: buildCard(tokenOnlyWrap()),
  bare: buildCard(
    sampleWrap({ longestStreak: null, topTools: [], tokens: null, peakHour: null, persona: null })
  )
}

describe('layoutCard', () => {
  for (const id of CARD_SIZE_IDS) {
    for (const [name, card] of Object.entries(cards)) {
      it(`keeps the ${name} card inside ${id} with nothing overlapping`, () => {
        const size = CARD_SIZES[id]
        const boxes = Object.values(layoutCard(size, card))
        for (const box of boxes) {
          expect(box.width).toBeGreaterThan(0)
          expect(box.height).toBeGreaterThan(0)
          expect(box.left).toBeGreaterThanOrEqual(0)
          expect(box.top).toBeGreaterThanOrEqual(0)
          expect(box.left + box.width).toBeLessThanOrEqual(size.width)
          expect(box.top + box.height).toBeLessThanOrEqual(size.height)
        }
        boxes.forEach((a, i) =>
          boxes.slice(i + 1).forEach((b) => {
            const apart =
              a.left + a.width <= b.left + 0.01 ||
              b.left + b.width <= a.left + 0.01 ||
              a.top + a.height <= b.top + 0.01 ||
              b.top + b.height <= a.top + 0.01
            expect(apart).toBe(true)
          })
        )
      })
    }
  }

  it('gives the height of missing rows to the others', () => {
    const full = layoutCard(CARD_SIZES.post, cards.full)
    const bare = layoutCard(CARD_SIZES.post, cards.bare)
    expect(bare.tools).toBeUndefined()
    expect(bare.streak).toBeUndefined()
    expect(bare.lead!.width).toBeGreaterThan(full.lead!.width)
    expect(bare.lead!.height).toBeGreaterThan(full.lead!.height)
  })
})

describe('fitText', () => {
  it('stays under the ceiling and inside the width', () => {
    expect(fitText('42', 1000, 200)).toBe(200)
    expect(fitText('1,234.5B', 300, 200) * displayWidth('1,234.5B')).toBeLessThanOrEqual(300)
  })
})

describe('pixelGrid', () => {
  it('holds every day of any tracked span inside the strip', () => {
    for (let count = 1; count <= 366; count++) {
      const { rows, columns, cell } = pixelGrid(count, 940, 90)
      expect(rows * columns).toBeGreaterThanOrEqual(count)
      expect(columns * cell.width).toBeLessThanOrEqual(940.01)
      expect(rows * cell.height).toBeLessThanOrEqual(90.01)
    }
  })
})
