import { describe, expect, it } from 'vitest'
import {
  initialStory,
  resolveKey,
  resolvePress,
  storyReducer,
  type StoryAction,
  type StoryState
} from './storyMachine'

const play = (count: number, ...actions: StoryAction['type'][]): StoryState =>
  actions.reduce(
    (state, type) => storyReducer(state, type === 'hold' ? { type, held: true } : { type }),
    initialStory(count)
  )

describe('storyReducer', () => {
  it('waits on the entry screen until it is started', () => {
    expect(play(5, 'next', 'prev', 'togglePause').index).toBe(-1)
    expect(play(5, 'start').index).toBe(0)
  })

  it('stops at both ends', () => {
    expect(play(3, 'start', 'prev').index).toBe(0)
    expect(play(3, 'start', 'next', 'next', 'next', 'next').index).toBe(2)
  })

  it('remembers which way it is heading', () => {
    expect(play(4, 'start', 'next').direction).toBe(1)
    expect(play(4, 'start', 'next', 'prev').direction).toBe(-1)
  })

  it('keeps a pause across slides but lets go of a hold', () => {
    expect(play(4, 'start', 'togglePause', 'next')).toMatchObject({ index: 1, paused: true })
    expect(play(4, 'start', 'hold', 'next')).toMatchObject({ index: 1, held: false })
  })

  it('restarts from the first slide, playing', () => {
    expect(play(4, 'start', 'next', 'togglePause', 'restart')).toMatchObject({
      index: 0,
      paused: false
    })
  })
})

describe('resolvePress', () => {
  const press = { dx: 0, dy: 0, ms: 80, xRatio: 0.8, held: false }

  it('goes back on the left 30% and on everywhere else', () => {
    expect(resolvePress({ ...press, xRatio: 0.29 })).toBe('prev')
    expect(resolvePress({ ...press, xRatio: 0.31 })).toBe('next')
  })

  it('reads a swipe by distance or by speed', () => {
    expect(resolvePress({ ...press, dx: -120, ms: 2_000 })).toBe('next')
    expect(resolvePress({ ...press, dx: 120, ms: 2_000 })).toBe('prev')
    expect(resolvePress({ ...press, dx: -24, ms: 90 })).toBe('next')
    expect(resolvePress({ ...press, dx: -24, ms: 900 })).toBeNull()
  })

  it('ignores a vertical drag, and a hold that only ended', () => {
    expect(resolvePress({ ...press, dx: 20, dy: 90 })).toBeNull()
    expect(resolvePress({ ...press, held: true })).toBeNull()
  })
})

describe('resolveKey', () => {
  const key = { key: 'ArrowRight', repeat: false, modified: false, onControl: false }

  it('maps arrows and Space', () => {
    expect(resolveKey(key)).toBe('next')
    expect(resolveKey({ ...key, key: 'ArrowLeft' })).toBe('prev')
    expect(resolveKey({ ...key, key: ' ' })).toBe('togglePause')
    expect(resolveKey({ ...key, key: 'a' })).toBeNull()
  })

  it('leaves Space to a focused button and shortcuts to the browser', () => {
    expect(resolveKey({ ...key, key: ' ', onControl: true })).toBeNull()
    expect(resolveKey({ ...key, modified: true })).toBeNull()
    expect(resolveKey({ ...key, repeat: true })).toBeNull()
  })
})
