// The wrap's soundtrack: one element, one track, one mute that is the site's
// own. Pure module with its browser parts passed in, so the whole life of the
// track runs under vitest in Node.
//
// Two rules shape it. A missing file must be invisible, so nothing is
// requested until the build says the track exists. And reduced motion means
// silence until the visitor asks for sound here.

import { MUSIC_MUTED_KEY, parseStoredMuted } from '@/lib/backgroundMusic'

export const WRAP_TRACK_SRC = '/audio/wrapped/wrapped-2026.mp3'
export const WRAP_VOLUME = 0.35
export const WRAP_DUCK_VOLUME = 0.14
export const FADE_IN_MS = 900
export const FADE_OUT_MS = 1_200
const MUTE_FADE_MS = 180
const DUCK_DOWN_MS = 90
const DUCK_HOLD_MS = 220
const DUCK_UP_MS = 480
const RAMP_TICK_MS = 25

/** The slice of HTMLAudioElement used here. */
export interface WrapTrack {
  src: string
  preload: string
  loop: boolean
  volume: number
  readonly paused: boolean
  play(): Promise<void>
  pause(): void
  addEventListener(type: 'error', listener: () => void): void
  removeEventListener(type: 'error', listener: () => void): void
}

export interface WrapAudioDeps {
  createTrack: () => WrapTrack
  /** Null when storage is blocked. */
  storage: Pick<Storage, 'getItem' | 'setItem'> | null
  motionReduced: () => boolean
  /** Whether the mp3 shipped with this build. */
  trackAvailable: () => Promise<boolean>
}

export interface WrapAudio {
  readonly muted: boolean
  /** The story is running. Call inside the tap, so play() is allowed. */
  play(): void
  /** The story reached its last card: fade out and stop. */
  finish(): void
  /** Dip under a transition sound. */
  duck(): void
  /** Flips and remembers the site-wide music mute. Returns the new state. */
  toggleMuted(): boolean
  /** Another tab changed the stored mute. Returns the state here. */
  syncStored(raw: string | null): boolean
  setHidden(hidden: boolean): void
  dispose(): void
}

export function createWrapAudio(deps: WrapAudioDeps): WrapAudio {
  let track: WrapTrack | null = null
  let available = false
  let wanted = false
  let hidden = false
  let disposed = false
  let askedForSound = false
  let ramp: ReturnType<typeof setInterval> | null = null
  let duckTimer: ReturnType<typeof setTimeout> | null = null

  const readStored = (): string | null => {
    try {
      return deps.storage?.getItem(MUSIC_MUTED_KEY) ?? null
    } catch {
      return null
    }
  }
  let muted = parseStoredMuted(readStored()) || deps.motionReduced()

  const stopTimers = () => {
    if (ramp) clearInterval(ramp)
    if (duckTimer) clearTimeout(duckTimer)
    ramp = duckTimer = null
  }

  const rampTo = (target: number, ms: number, done?: () => void) => {
    if (ramp) clearInterval(ramp)
    const element = track
    if (!element) return
    const from = element.volume
    const startedAt = Date.now()
    ramp = setInterval(() => {
      const t = Math.min(1, (Date.now() - startedAt) / ms)
      element.volume = Math.min(1, Math.max(0, from + (target - from) * t))
      if (t < 1) return
      if (ramp) clearInterval(ramp)
      ramp = null
      done?.()
    }, RAMP_TICK_MS)
  }

  const onError = () => {
    // A bad or missing file is the same as no soundtrack.
    available = false
    stopTimers()
  }

  const settle = (fadeOutMs: number) => {
    if (disposed) return
    const audible = available && wanted && !muted && !hidden
    if (!audible) {
      if (duckTimer) clearTimeout(duckTimer)
      duckTimer = null
      if (track && !track.paused) rampTo(0, fadeOutMs, () => track?.pause())
      return
    }
    if (!track) {
      track = deps.createTrack()
      track.preload = 'auto'
      track.loop = true
      track.volume = 0
      track.addEventListener('error', onError)
      track.src = WRAP_TRACK_SRC
    }
    // Autoplay may still refuse. The next tap comes back through here.
    if (track.paused) track.play().catch(() => {})
    rampTo(WRAP_VOLUME, FADE_IN_MS)
  }

  void deps.trackAvailable().then(
    (value) => {
      available = value
      settle(MUTE_FADE_MS)
    },
    () => {}
  )

  return {
    get muted() {
      return muted
    },
    play() {
      if (wanted && track && !track.paused) return
      wanted = true
      settle(MUTE_FADE_MS)
    },
    finish() {
      if (!wanted) return
      wanted = false
      settle(FADE_OUT_MS)
    },
    duck() {
      if (disposed || !available || !wanted || muted || hidden || !track || track.paused) return
      if (duckTimer) clearTimeout(duckTimer)
      rampTo(WRAP_DUCK_VOLUME, DUCK_DOWN_MS)
      duckTimer = setTimeout(() => {
        duckTimer = null
        rampTo(WRAP_VOLUME, DUCK_UP_MS)
      }, DUCK_DOWN_MS + DUCK_HOLD_MS)
    },
    toggleMuted() {
      muted = !muted
      if (!muted) askedForSound = true
      try {
        deps.storage?.setItem(MUSIC_MUTED_KEY, muted ? '1' : '0')
      } catch {
        // Private mode: the choice still holds for this visit.
      }
      settle(MUTE_FADE_MS)
      return muted
    },
    syncStored(raw) {
      const next = parseStoredMuted(raw) || (deps.motionReduced() && !askedForSound)
      if (next !== muted) {
        muted = next
        settle(MUTE_FADE_MS)
      }
      return muted
    },
    setHidden(next) {
      if (hidden === next) return
      hidden = next
      settle(MUTE_FADE_MS)
    },
    dispose() {
      if (disposed) return
      disposed = true
      stopTimers()
      const element = track
      if (!element) return
      element.removeEventListener('error', onError)
      if (element.paused) return
      // Leaving mid-song still fades: the element outlives the page view.
      rampTo(0, MUTE_FADE_MS, () => element.pause())
    }
  }
}
