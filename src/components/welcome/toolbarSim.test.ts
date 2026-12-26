import { describe, expect, it } from 'vitest'
import { clickToolbar, pinRecipe, pinStepIndex, type PinState, type PinTarget } from './toolbarSim'

function play(family: 'chrome' | 'firefox', clicks: PinTarget[]): PinState {
  const recipe = pinRecipe(family, null)
  return clicks.reduce<PinState>((state, target) => clickToolbar(state, target, recipe), 'closed')
}

describe('pinRecipe', () => {
  it('is two clicks in Chromium and three in Firefox', () => {
    expect(pinRecipe('chrome', null).steps.map((s) => s.target)).toEqual(['menu', 'pin'])
    expect(pinRecipe('firefox', null).steps.map((s) => s.target)).toEqual(['menu', 'cog', 'pin'])
  })

  it('shows Opera its cube', () => {
    expect(pinRecipe('chrome', 'Opera').glyph).toBe('cube')
    expect(pinRecipe('chrome', 'Brave').glyph).toBe('puzzle')
  })
})

describe('clickToolbar', () => {
  it('pins when the steps are clicked in order', () => {
    expect(play('chrome', ['menu', 'pin'])).toBe('pinned')
    expect(play('firefox', ['menu', 'cog', 'pin'])).toBe('pinned')
  })

  it('ignores a click that skips a step', () => {
    expect(play('chrome', ['pin'])).toBe('closed')
    expect(play('firefox', ['menu', 'pin'])).toBe('menu')
  })

  it('closes the menu on a second click, like the real button', () => {
    expect(play('chrome', ['menu', 'menu'])).toBe('closed')
    expect(play('firefox', ['menu', 'cog', 'menu'])).toBe('closed')
  })

  it('stays pinned', () => {
    expect(play('chrome', ['menu', 'pin', 'menu'])).toBe('pinned')
  })
})

describe('pinStepIndex', () => {
  it('points past the last step once pinned', () => {
    for (const family of ['chrome', 'firefox'] as const) {
      const recipe = pinRecipe(family, null)
      expect(pinStepIndex('closed', recipe)).toBe(0)
      expect(pinStepIndex('pinned', recipe)).toBe(recipe.steps.length)
    }
  })
})
