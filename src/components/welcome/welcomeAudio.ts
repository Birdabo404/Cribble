// Welcome intro voice clip: path catalog, random pick, pure play/skip
// decisions, and the one-shot playback session (autoplay fallback +
// ambience ducking). Pure module (no React, no top-level window access)
// so vitest exercises the whole lifecycle directly in Node.

import { MUSIC_MUTED_KEY, parseStoredMuted } from '@/lib/backgroundMusic'
import { SFX_MUTED_KEY, parseStoredSfxMuted } from '@/lib/sfx'
import type { IntroDestination } from './welcomeRoute'

export const WELCOME_VOICE_CLIPS: readonly string[] = [
  '/audio/welcome-to-cribble.mp3',
  '/audio/welcome-to-cribble2.mp3',
  '/audio/welcome-to-cribble3.mp3'
]

/** Matches page.tsx's normal ambience level; voice playback dips it and restores it here. */
export const WELCOME_AMBIENCE_VOLUME = 0.32
export const WELCOME_AMBIENCE_DUCK_VOLUME = 0.12
export const WELCOME_VOICE_VOLUME = 0.9

export function pickWelcomeVoiceClip(rng: () => number = Math.random): string {
  const roll = rng()
  if (!Number.isFinite(roll)) return WELCOME_VOICE_CLIPS[0]
  const index = Math.min(
    WELCOME_VOICE_CLIPS.length - 1,
    Math.max(0, Math.floor(roll * WELCOME_VOICE_CLIPS.length))
  )
  return WELCOME_VOICE_CLIPS[index]
}

export interface WelcomeVoiceGuardInput {
  stage: string
  /** True on a fastResume self-reload (and while reconnecting). */
  reconnecting: boolean
  statusKnown: boolean
  /** introDestination() for this visit; null until statusKnown. */
  destination: IntroDestination | null
  muted: boolean
}

/**
 * Stored audio mute flags. Both device-local switches in Appearance → Sound
 * count: someone who silenced audio on this browser shouldn't get a surprise
 * voiceover on /welcome. Storage failures fail open, like BackgroundMusicProvider.
 */
export function readWelcomeAudioMuted(
  storage?: Pick<Storage, 'getItem'> | null
): boolean {
  try {
    const source =
      storage !== undefined
        ? storage
        : typeof window === 'undefined'
          ? null
          : window.localStorage
    if (!source) return false
    return (
      parseStoredMuted(source.getItem(MUSIC_MUTED_KEY)) ||
      parseStoredSfxMuted(source.getItem(SFX_MUTED_KEY))
    )
  } catch {
    return false
  }
}

export function isWelcomeAudioMuteKey(key: string | null): boolean {
  return key === MUSIC_MUTED_KEY || key === SFX_MUTED_KEY
}

/**
 * Whether the intro voice should start now. Waiting for statusKnown (and a
 * non-'leave' destination) keeps already-onboarded visitors who bounce
 * straight out to /dashboard from hearing even a sliver of the clip: intro
 * can't advance before statusKnown anyway, so new visitors still hear it
 * inside the brand moment.
 */
export function shouldPlayWelcomeVoice(input: WelcomeVoiceGuardInput): boolean {
  if (input.muted || input.reconnecting || !input.statusKnown) return false
  if (input.stage !== 'intro') return false
  return input.destination !== null && input.destination !== 'leave'
}

/** Once autoplay blocked the intro attempt, a gesture anywhere still on /welcome may start it. */
export function canPlayWelcomeVoiceOnGesture(
  input: Pick<WelcomeVoiceGuardInput, 'muted' | 'reconnecting' | 'destination'>
): boolean {
  return (
    !input.muted &&
    !input.reconnecting &&
    input.destination !== null &&
    input.destination !== 'leave'
  )
}

/** Minimal structural slices of HTMLAudioElement / window, satisfied by both DOM and test fakes. */
export interface WelcomeVoiceAudio {
  src: string
  preload: string
  volume: number
  loop: boolean
  currentTime: number
  play(): Promise<void>
  pause(): void
  addEventListener(type: string, listener: (event: Event) => void): void
  removeEventListener(type: string, listener: (event: Event) => void): void
}

export interface WelcomeVoiceEventTarget {
  addEventListener(
    type: string,
    listener: (event: Event) => void,
    capture?: boolean
  ): void
  removeEventListener(
    type: string,
    listener: (event: Event) => void,
    capture?: boolean
  ): void
}

export interface WelcomeVoiceSessionOptions {
  createAudio: () => WelcomeVoiceAudio
  getAmbience: () => { volume: number } | null
  target: WelcomeVoiceEventTarget
  pickClip?: () => string
}

export interface WelcomeVoiceSession {
  update(context: WelcomeVoiceGuardInput): void
  dispose(): void
}

type SessionState =
  | 'idle'
  | 'attempting'
  | 'awaiting-gesture'
  | 'fallback-attempting'
  | 'playing'
  | 'done'

/**
 * Owns one voice Audio element for one visit. `update` feeds fresh route/guard
 * state from React; `dispose` releases every listener and pauses the element.
 *
 * Playback guarantees:
 * - src is attached lazily on the first real attempt, so skipped visits never
 *   even download the clip.
 * - At most one successful playback per session: initial play() plus at most
 *   one gesture fallback after a rejection, never a loop of retries.
 * - pointerdown and keydown listeners are removed together on the first
 *   gesture (or on cancel/dispose), so neither event can re-trigger the other.
 */
export function createWelcomeVoiceSession(
  options: WelcomeVoiceSessionOptions
): WelcomeVoiceSession {
  const { target } = options
  const pickClip = options.pickClip ?? pickWelcomeVoiceClip
  const audio = options.createAudio()
  audio.preload = 'none'
  audio.volume = WELCOME_VOICE_VOLUME
  audio.loop = false

  let state: SessionState = 'idle'
  let context: WelcomeVoiceGuardInput | null = null
  let clip: string | null = null
  let gestureArmed = false
  let disposed = false

  function restoreAmbience(): void {
    const ambience = options.getAmbience()
    if (ambience) ambience.volume = WELCOME_AMBIENCE_VOLUME
  }

  function duckAmbience(): void {
    const ambience = options.getAmbience()
    if (ambience) ambience.volume = WELCOME_AMBIENCE_DUCK_VOLUME
  }

  function disarmGesture(): void {
    if (!gestureArmed) return
    // Capture phase (like SfxProvider) so stopPropagation in widgets can't
    // eat the one gesture this fallback needs; remove with matching flag.
    target.removeEventListener('pointerdown', onGesture, true)
    target.removeEventListener('keydown', onGesture, true)
    gestureArmed = false
  }

  function armGesture(): void {
    if (gestureArmed || disposed) return
    target.addEventListener('pointerdown', onGesture, true)
    target.addEventListener('keydown', onGesture, true)
    gestureArmed = true
  }

  function startAttempt(kind: 'attempting' | 'fallback-attempting'): void {
    if (disposed) return
    clip ??= pickClip()
    if (!audio.src) audio.src = clip
    state = kind

    const onResolved = () => {
      if (disposed || state !== kind) return
      state = 'playing'
      duckAmbience()
    }
    const onRejected = () => {
      if (disposed || state !== kind) return
      if (kind === 'attempting') {
        if (!context || !canPlayWelcomeVoiceOnGesture(context)) {
          state = 'done'
          return
        }
        state = 'awaiting-gesture'
        armGesture()
      } else {
        state = 'done'
        restoreAmbience()
      }
    }

    try {
      // Called synchronously (especially inside onGesture) to preserve the
      // browser's user-activation window for the fallback play().
      audio.play().then(onResolved, onRejected)
    } catch {
      onRejected()
    }
  }

  function onGesture(): void {
    if (disposed || state !== 'awaiting-gesture') return
    disarmGesture()
    if (!context || !canPlayWelcomeVoiceOnGesture(context)) {
      state = 'done'
      return
    }
    startAttempt('fallback-attempting')
  }

  function onEnded(): void {
    if (disposed) return
    if (state !== 'playing' && state !== 'attempting' && state !== 'fallback-attempting') {
      return
    }
    state = 'done'
    disarmGesture()
    restoreAmbience()
  }

  function onError(): void {
    if (disposed) return
    if (state !== 'playing' && state !== 'attempting' && state !== 'fallback-attempting') {
      return
    }
    state = 'done'
    disarmGesture()
    restoreAmbience()
    audio.pause()
  }

  audio.addEventListener('ended', onEnded)
  audio.addEventListener('error', onError)

  return {
    update(next: WelcomeVoiceGuardInput): void {
      if (disposed) return
      context = next
      if (state === 'done') return

      const blocked =
        next.muted || next.reconnecting || next.destination === 'leave'
      if (blocked) {
        if (state === 'awaiting-gesture') {
          disarmGesture()
          state = 'done'
        } else if (
          state === 'attempting' ||
          state === 'fallback-attempting' ||
          state === 'playing'
        ) {
          state = 'done'
          disarmGesture()
          audio.pause()
          restoreAmbience()
        }
        return
      }

      if (state === 'idle' && shouldPlayWelcomeVoice(next)) {
        startAttempt('attempting')
      }
    },

    dispose(): void {
      if (disposed) return
      disposed = true
      state = 'done'
      disarmGesture()
      audio.removeEventListener('ended', onEnded)
      audio.removeEventListener('error', onError)
      audio.pause()
      audio.currentTime = 0
      restoreAmbience()
    }
  }
}
