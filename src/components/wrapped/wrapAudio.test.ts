import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MUSIC_MUTED_KEY } from '@/lib/backgroundMusic'
import {
  createWrapAudio,
  FADE_IN_MS,
  FADE_OUT_MS,
  WRAP_DUCK_VOLUME,
  WRAP_TRACK_SRC,
  WRAP_VOLUME,
  type WrapTrack
} from './wrapAudio'

class FakeTrack implements WrapTrack {
  src = ''
  preload = ''
  loop = false
  volume = 1
  paused = true
  refuse = false
  private onError: (() => void) | null = null
  play() {
    if (this.refuse) return Promise.reject(new Error('NotAllowedError'))
    this.paused = false
    return Promise.resolve()
  }
  pause() {
    this.paused = true
  }
  addEventListener(_: 'error', listener: () => void) {
    this.onError = listener
  }
  removeEventListener() {
    this.onError = null
  }
  fail() {
    this.onError?.()
  }
}

function setup({
  stored = null as string | null,
  reduced = false,
  available = true,
  storageBlocked = false
} = {}) {
  const track = new FakeTrack()
  const createTrack = vi.fn(() => track)
  const saved = new Map<string, string>(stored === null ? [] : [[MUSIC_MUTED_KEY, stored]])
  const audio = createWrapAudio({
    createTrack,
    storage: storageBlocked
      ? {
          getItem: () => {
            throw new Error('SecurityError')
          },
          setItem: () => {
            throw new Error('SecurityError')
          }
        }
      : { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) },
    motionReduced: () => reduced,
    trackAvailable: () => Promise.resolve(available)
  })
  return { audio, track, createTrack, saved }
}

/** Lets the manifest promise settle, then runs the clock. */
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('createWrapAudio', () => {
  it('loads nothing before the story starts, then fades the local track in', async () => {
    const { audio, track, createTrack } = setup()
    await pass(100)
    expect(createTrack).not.toHaveBeenCalled()

    audio.play()
    expect(track).toMatchObject({ src: WRAP_TRACK_SRC, loop: true, volume: 0, paused: false })
    await pass(FADE_IN_MS / 2)
    expect(track.volume).toBeGreaterThan(0.1)
    expect(track.volume).toBeLessThan(WRAP_VOLUME)
    await pass(FADE_IN_MS)
    expect(track.volume).toBeCloseTo(WRAP_VOLUME)
  })

  it('never creates an element when the build has no track', async () => {
    const { audio, createTrack } = setup({ available: false })
    audio.play()
    await pass(2_000)
    audio.duck()
    audio.toggleMuted()
    audio.toggleMuted()
    await pass(2_000)
    audio.finish()
    audio.dispose()
    expect(createTrack).not.toHaveBeenCalled()
  })

  it('stays quiet when the file turns out to be broken', async () => {
    const { audio, track } = setup()
    await pass(0)
    audio.play()
    track.fail()
    const volume = track.volume
    await pass(2_000)
    expect(track.volume).toBe(volume)
    expect(() => audio.duck()).not.toThrow()
  })

  it('swallows an autoplay refusal and tries again on the next tap', async () => {
    const { audio, track } = setup()
    track.refuse = true
    await pass(0)
    audio.play()
    await pass(50)
    expect(track.paused).toBe(true)
    track.refuse = false
    audio.play()
    expect(track.paused).toBe(false)
  })

  it('starts muted when the site is muted', async () => {
    const { audio, createTrack } = setup({ stored: '1' })
    expect(audio.muted).toBe(true)
    audio.play()
    await pass(2_000)
    expect(createTrack).not.toHaveBeenCalled()
  })

  it('starts muted under reduced motion until asked for sound', async () => {
    const { audio, track, createTrack, saved } = setup({ reduced: true, stored: '0' })
    expect(audio.muted).toBe(true)
    audio.play()
    await pass(2_000)
    expect(createTrack).not.toHaveBeenCalled()

    expect(audio.toggleMuted()).toBe(false)
    expect(saved.get(MUSIC_MUTED_KEY)).toBe('0')
    await pass(2_000)
    expect(track.volume).toBeCloseTo(WRAP_VOLUME)
  })

  it('stores the mute as 1 or 0 and stops the track', async () => {
    const { audio, track, saved } = setup()
    await pass(0)
    audio.play()
    await pass(1_000)
    expect(audio.toggleMuted()).toBe(true)
    expect(saved.get(MUSIC_MUTED_KEY)).toBe('1')
    await pass(500)
    expect(track).toMatchObject({ paused: true, volume: 0 })
    audio.toggleMuted()
    expect(saved.get(MUSIC_MUTED_KEY)).toBe('0')
    expect(track.paused).toBe(false)
  })

  it('follows a mute from another tab, but not an unmute under reduced motion', async () => {
    const plain = setup()
    expect(plain.audio.syncStored('1')).toBe(true)
    expect(plain.audio.syncStored('0')).toBe(false)

    const reduced = setup({ reduced: true })
    expect(reduced.audio.syncStored('0')).toBe(true)
    reduced.audio.toggleMuted()
    expect(reduced.audio.syncStored('1')).toBe(true)
    expect(reduced.audio.syncStored('0')).toBe(false)
  })

  it('works for the visit when storage is blocked', () => {
    const { audio } = setup({ storageBlocked: true })
    expect(audio.muted).toBe(false)
    expect(audio.toggleMuted()).toBe(true)
  })

  it('ducks under a transition and comes back', async () => {
    const { audio, track } = setup()
    await pass(0)
    audio.play()
    await pass(1_000)
    audio.duck()
    await pass(150)
    expect(track.volume).toBeCloseTo(WRAP_DUCK_VOLUME)
    await pass(1_000)
    expect(track.volume).toBeCloseTo(WRAP_VOLUME)
  })

  it('fades out on the last card and returns when the reader goes back', async () => {
    const { audio, track } = setup()
    await pass(0)
    audio.play()
    await pass(1_000)
    audio.finish()
    await pass(FADE_OUT_MS + 100)
    expect(track).toMatchObject({ paused: true, volume: 0 })
    audio.play()
    await pass(1_000)
    expect(track.paused).toBe(false)
    expect(track.volume).toBeCloseTo(WRAP_VOLUME)
  })

  it('pauses with the tab', async () => {
    const { audio, track } = setup()
    await pass(0)
    audio.play()
    await pass(1_000)
    audio.setHidden(true)
    await pass(500)
    expect(track.paused).toBe(true)
    audio.setHidden(false)
    expect(track.paused).toBe(false)
  })

  it('fades out when the page goes away', async () => {
    const { audio, track } = setup()
    await pass(0)
    audio.play()
    await pass(1_000)
    audio.dispose()
    await pass(500)
    expect(track.paused).toBe(true)
  })
})
