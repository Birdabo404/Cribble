// The story as a state machine, plus the two translators that feed it:
// pointer gestures and keys. No DOM in here.

export interface StoryState {
  /** -1 is the entry screen; slides count from 0. */
  index: number
  count: number
  direction: 1 | -1
  /** Paused by the button or Space. Sticks until undone. */
  paused: boolean
  /** Held down with a finger. Ends with the press. */
  held: boolean
}

export type StoryAction =
  | { type: 'start' }
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'restart' }
  | { type: 'togglePause' }
  | { type: 'hold'; held: boolean }

export const initialStory = (count: number): StoryState => ({
  index: -1,
  count,
  direction: 1,
  paused: false,
  held: false
})

export function storyReducer(state: StoryState, action: StoryAction): StoryState {
  const started = state.index >= 0
  switch (action.type) {
    case 'start':
      return started || state.count === 0 ? state : { ...state, index: 0, direction: 1 }
    case 'next':
      return !started || state.index >= state.count - 1
        ? state
        : { ...state, index: state.index + 1, direction: 1, held: false }
    case 'prev':
      return state.index <= 0
        ? state
        : { ...state, index: state.index - 1, direction: -1, held: false }
    case 'restart':
      return started ? { ...state, index: 0, direction: -1, paused: false, held: false } : state
    case 'togglePause':
      return started ? { ...state, paused: !state.paused } : state
    case 'hold':
      return !started || state.held === action.held ? state : { ...state, held: action.held }
    default: {
      const exhaustive: never = action
      return exhaustive
    }
  }
}

/** A press longer than this is a hold, not a tap. */
export const HOLD_MS = 220
const TAP_SLOP_PX = 10
const SWIPE_PX = 44
/** Px per ms. A flick this quick counts however short it was. */
const FLICK_SPEED = 0.11
/** The left share of the screen that goes back. */
export const BACK_ZONE = 0.3

export interface PressEnd {
  dx: number
  dy: number
  /** How long the press lasted. */
  ms: number
  /** Where the press ended, as a share of the stage width. */
  xRatio: number
  held: boolean
}

/** What a finished press means. A hold only resumes, unless it became a swipe. */
export function resolvePress({ dx, dy, ms, xRatio, held }: PressEnd): 'next' | 'prev' | null {
  const sideways = Math.abs(dx) > TAP_SLOP_PX && Math.abs(dx) > Math.abs(dy) * 1.2
  if (sideways && (Math.abs(dx) >= SWIPE_PX || Math.abs(dx) / ms > FLICK_SPEED)) {
    return dx < 0 ? 'next' : 'prev'
  }
  if (held || Math.abs(dx) > TAP_SLOP_PX || Math.abs(dy) > TAP_SLOP_PX) return null
  return xRatio < BACK_ZONE ? 'prev' : 'next'
}

export interface KeyPress {
  key: string
  repeat: boolean
  /** Cmd, Ctrl or Alt is down: the browser's shortcut, not ours. */
  modified: boolean
  /** Focus is on a button or link, which Space already activates. */
  onControl: boolean
}

export function resolveKey(press: KeyPress): 'next' | 'prev' | 'togglePause' | null {
  if (press.repeat || press.modified) return null
  switch (press.key) {
    case 'ArrowRight':
      return 'next'
    case 'ArrowLeft':
      return 'prev'
    case ' ':
      return press.onControl ? null : 'togglePause'
    default:
      return null
  }
}
