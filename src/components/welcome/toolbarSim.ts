// The PIN beat's practice toolbar as data: which clicks this browser needs,
// in order. Chromium pins from the row itself; Firefox puts "Pin to
// Toolbar" in the menu behind the row's cog, so it takes one more.
import type { ChromiumForkName, ExtensionBrowserFamily } from '@/lib/extensionInstall'

export type PinTarget = 'menu' | 'cog' | 'pin'
export type PinState = 'closed' | 'menu' | 'options' | 'pinned'
/** The glyph on the button that opens the extensions menu. */
export type MenuGlyph = 'puzzle' | 'cube'

export interface PinRecipe {
  glyph: MenuGlyph
  /** One line per click, in order. */
  steps: readonly { target: PinTarget; label: string }[]
}

export function pinRecipe(
  family: ExtensionBrowserFamily | null,
  forkName: ChromiumForkName | null
): PinRecipe {
  if (family === 'firefox') {
    return {
      glyph: 'puzzle',
      steps: [
        { target: 'menu', label: 'Click the puzzle piece' },
        { target: 'cog', label: 'Click the cog next to Cribble' },
        { target: 'pin', label: 'Choose Pin to Toolbar' }
      ]
    }
  }
  const cube = forkName === 'Opera'
  return {
    glyph: cube ? 'cube' : 'puzzle',
    steps: [
      { target: 'menu', label: cube ? 'Click the cube' : 'Click the puzzle piece' },
      { target: 'pin', label: 'Click the pin next to Cribble' }
    ]
  }
}

/** Clicks completed in a given state. */
export function pinStepIndex(state: PinState, recipe: PinRecipe): number {
  switch (state) {
    case 'closed':
      return 0
    case 'menu':
      return 1
    case 'options':
      return 2
    case 'pinned':
      return recipe.steps.length
    default: {
      const exhaustive: never = state
      return exhaustive
    }
  }
}

/** One click on the practice toolbar. The menu button toggles, like the
 *  real one; a click that isn't the next step changes nothing. */
export function clickToolbar(
  state: PinState,
  target: PinTarget,
  recipe: PinRecipe
): PinState {
  if (state === 'pinned') return state
  if (target === 'menu') return state === 'closed' ? 'menu' : 'closed'
  const next = recipe.steps[pinStepIndex(state, recipe)]
  if (next?.target !== target) return state
  return target === 'cog' ? 'options' : 'pinned'
}
