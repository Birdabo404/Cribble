import { afterEach, describe, expect, it, vi } from 'vitest'
import { MUSIC_MUTED_KEY } from '@/lib/backgroundMusic'
import { SFX_MUTED_KEY } from '@/lib/sfx'
import {
  WELCOME_AMBIENCE_DUCK_VOLUME,
  WELCOME_AMBIENCE_VOLUME,
  WELCOME_VOICE_CLIPS,
  WELCOME_VOICE_VOLUME,
  canPlayWelcomeVoiceOnGesture,
  createWelcomeVoiceSession,
  isWelcomeAudioMuteKey,
  pickWelcomeVoiceClip,
  readWelcomeAudioMuted,
  shouldPlayWelcomeVoice,
  type WelcomeVoiceAudio,
  type WelcomeVoiceEventTarget,
  type WelcomeVoiceGuardInput
} from './welcomeAudio'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('pickWelcomeVoiceClip', () => {
  it('exports the three canonical clip paths outside public/audio/intro', () => {
    expect(WELCOME_VOICE_CLIPS).toEqual([
      '/audio/welcome-to-cribble.mp3',
      '/audio/welcome-to-cribble2.mp3',
      '/audio/welcome-to-cribble3.mp3'
    ])
  })

  it('maps rng values across each third of the range to the matching clip', () => {
    expect(pickWelcomeVoiceClip(() => 0)).toBe(WELCOME_VOICE_CLIPS[0])
    expect(pickWelcomeVoiceClip(() => 0.33)).toBe(WELCOME_VOICE_CLIPS[0])
    expect(pickWelcomeVoiceClip(() => 1 / 3)).toBe(WELCOME_VOICE_CLIPS[1])
    expect(pickWelcomeVoiceClip(() => 0.65)).toBe(WELCOME_VOICE_CLIPS[1])
    expect(pickWelcomeVoiceClip(() => 2 / 3)).toBe(WELCOME_VOICE_CLIPS[2])
    expect(pickWelcomeVoiceClip(() => 0.999999)).toBe(WELCOME_VOICE_CLIPS[2])
  })

  it('can pick every clip across a sequence of rolls', () => {
    const rolls = [0.05, 0.5, 0.95]
    const picked = rolls.map((roll) => pickWelcomeVoiceClip(() => roll))
    expect(new Set(picked)).toEqual(new Set(WELCOME_VOICE_CLIPS))
  })

  it('defaults to Math.random', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    expect(pickWelcomeVoiceClip()).toBe(WELCOME_VOICE_CLIPS[1])
  })

  it('stays in bounds for out-of-range or non-finite rng output', () => {
    expect(pickWelcomeVoiceClip(() => 1)).toBe(WELCOME_VOICE_CLIPS[2])
    expect(pickWelcomeVoiceClip(() => -0.5)).toBe(WELCOME_VOICE_CLIPS[0])
    expect(WELCOME_VOICE_CLIPS).toContain(pickWelcomeVoiceClip(() => Number.NaN))
  })
})

function storageFrom(entries: Record<string, string>): Pick<Storage, 'getItem'> {
  return {
    getItem: (key: string) => entries[key] ?? null
  }
}

describe('readWelcomeAudioMuted', () => {
  it('is false when no mute preference is stored', () => {
    expect(readWelcomeAudioMuted(storageFrom({}))).toBe(false)
    expect(readWelcomeAudioMuted(storageFrom({ [MUSIC_MUTED_KEY]: '0' }))).toBe(false)
    expect(readWelcomeAudioMuted(storageFrom({ [MUSIC_MUTED_KEY]: 'yes' }))).toBe(false)
  })

  it('respects the background music mute flag', () => {
    expect(readWelcomeAudioMuted(storageFrom({ [MUSIC_MUTED_KEY]: '1' }))).toBe(true)
  })

  it('respects the interface sounds mute flag too', () => {
    expect(readWelcomeAudioMuted(storageFrom({ [SFX_MUTED_KEY]: '1' }))).toBe(true)
  })

  it('fails open when storage is missing or throws', () => {
    expect(readWelcomeAudioMuted(null)).toBe(false)
    const throwing = {
      getItem: () => {
        throw new Error('SecurityError')
      }
    }
    expect(readWelcomeAudioMuted(throwing)).toBe(false)

    vi.stubGlobal('window', {
      get localStorage(): Storage {
        throw new Error('SecurityError')
      }
    })
    expect(readWelcomeAudioMuted()).toBe(false)
  })

  it('reads window.localStorage by default and tolerates SSR', () => {
    vi.stubGlobal('window', {
      localStorage: storageFrom({ [MUSIC_MUTED_KEY]: '1' })
    })
    expect(readWelcomeAudioMuted()).toBe(true)

    vi.stubGlobal('window', undefined)
    expect(readWelcomeAudioMuted()).toBe(false)
  })
})

describe('isWelcomeAudioMuteKey', () => {
  it('matches only the audio mute keys', () => {
    expect(isWelcomeAudioMuteKey(MUSIC_MUTED_KEY)).toBe(true)
    expect(isWelcomeAudioMuteKey(SFX_MUTED_KEY)).toBe(true)
    expect(isWelcomeAudioMuteKey('cribble.welcome.progress')).toBe(false)
    expect(isWelcomeAudioMuteKey(null)).toBe(false)
  })
})

describe('shouldPlayWelcomeVoice', () => {
  const allowed: WelcomeVoiceGuardInput = {
    stage: 'intro',
    reconnecting: false,
    statusKnown: true,
    destination: 'questions',
    muted: false
  }

  it('allows the intro moment for a visitor staying in onboarding', () => {
    expect(shouldPlayWelcomeVoice(allowed)).toBe(true)
    for (const destination of ['questions', 'resume', 'extension', 'agent'] as const) {
      expect(shouldPlayWelcomeVoice({ ...allowed, destination })).toBe(true)
    }
  })

  it('skips fastResume / reconnect reloads', () => {
    expect(shouldPlayWelcomeVoice({ ...allowed, reconnecting: true })).toBe(false)
  })

  it('skips muted visitors', () => {
    expect(shouldPlayWelcomeVoice({ ...allowed, muted: true })).toBe(false)
  })

  it('waits for onboarding status and never plays for a straight-out dashboard bounce', () => {
    expect(
      shouldPlayWelcomeVoice({
        ...allowed,
        statusKnown: false,
        destination: null
      })
    ).toBe(false)
    expect(shouldPlayWelcomeVoice({ ...allowed, destination: null })).toBe(false)
    expect(shouldPlayWelcomeVoice({ ...allowed, destination: 'leave' })).toBe(false)
  })

  it('only triggers on the intro stage', () => {
    expect(shouldPlayWelcomeVoice({ ...allowed, stage: 'mode' })).toBe(false)
  })
})

describe('canPlayWelcomeVoiceOnGesture', () => {
  it('allows the first gesture anywhere still on /welcome', () => {
    for (const destination of ['questions', 'resume', 'extension', 'agent'] as const) {
      expect(
        canPlayWelcomeVoiceOnGesture({
          destination,
          reconnecting: false,
          muted: false
        })
      ).toBe(true)
    }
  })

  it('blocks gestures once leaving, reconnecting, or muted', () => {
    const base = { destination: 'questions' as const, reconnecting: false, muted: false }
    expect(canPlayWelcomeVoiceOnGesture({ ...base, destination: 'leave' })).toBe(false)
    expect(canPlayWelcomeVoiceOnGesture({ ...base, destination: null })).toBe(false)
    expect(canPlayWelcomeVoiceOnGesture({ ...base, reconnecting: true })).toBe(false)
    expect(canPlayWelcomeVoiceOnGesture({ ...base, muted: true })).toBe(false)
  })
})

type AudioListener = (event: Event) => void
type PlayOutcome = 'resolve' | 'reject' | 'pending'

class FakeAudio implements WelcomeVoiceAudio {
  src = ''
  preload = 'auto'
  volume = 1
  loop = false
  currentTime = 4
  playCalls = 0
  pauseCalls = 0
  outcomes: PlayOutcome[] = []
  pending: { resolve: () => void; reject: (reason: unknown) => void }[] = []
  private listeners = new Map<string, Set<AudioListener>>()

  addEventListener(type: string, listener: AudioListener): void {
    let set = this.listeners.get(type)
    if (!set) {
      set = new Set()
      this.listeners.set(type, set)
    }
    set.add(listener)
  }

  removeEventListener(type: string, listener: AudioListener): void {
    this.listeners.get(type)?.delete(listener)
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0
  }

  emit(type: string): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      listener({} as Event)
    }
  }

  play(): Promise<void> {
    this.playCalls += 1
    const outcome = this.outcomes.shift() ?? 'resolve'
    if (outcome === 'reject') return Promise.reject(new Error('NotAllowedError'))
    if (outcome === 'pending') {
      return new Promise<void>((resolve, reject) => {
        this.pending.push({ resolve, reject })
      })
    }
    return Promise.resolve()
  }

  pause(): void {
    this.pauseCalls += 1
  }
}

class FakeTarget implements WelcomeVoiceEventTarget {
  private listeners = new Map<string, Set<AudioListener>>()

  addEventListener(type: string, listener: AudioListener, capture = false): void {
    const key = `${type}:${capture}`
    let set = this.listeners.get(key)
    if (!set) {
      set = new Set()
      this.listeners.set(key, set)
    }
    set.add(listener)
  }

  removeEventListener(type: string, listener: AudioListener, capture = false): void {
    this.listeners.get(`${type}:${capture}`)?.delete(listener)
  }

  listenerCount(type: string): number {
    let count = 0
    for (const [key, set] of this.listeners) {
      if (key.startsWith(`${type}:`)) count += set.size
    }
    return count
  }

  dispatch(type: string): void {
    for (const [key, set] of [...this.listeners]) {
      if (!key.startsWith(`${type}:`)) continue
      for (const listener of [...set]) listener({} as Event)
    }
  }
}

const INTRO: WelcomeVoiceGuardInput = {
  stage: 'intro',
  reconnecting: false,
  statusKnown: true,
  destination: 'questions',
  muted: false
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}

function setupSession(
  outcomes: PlayOutcome[] = ['resolve'],
  pickClip: () => string = () => WELCOME_VOICE_CLIPS[1]
) {
  const voice = new FakeAudio()
  voice.outcomes = [...outcomes]
  const ambience = { volume: WELCOME_AMBIENCE_VOLUME }
  const target = new FakeTarget()
  const pick = vi.fn(pickClip)
  const session = createWelcomeVoiceSession({
    createAudio: () => voice,
    getAmbience: () => ambience,
    target,
    pickClip: pick
  })
  return { session, voice, ambience, target, pick }
}

describe('createWelcomeVoiceSession', () => {
  it('does not download or play until allowed, then plays one random clip once per visit', async () => {
    const { session, voice, pick } = setupSession(['resolve'])
    expect(voice.src).toBe('')
    expect(voice.playCalls).toBe(0)
    expect(pick).not.toHaveBeenCalled()

    session.update({ ...INTRO, statusKnown: false, destination: null })
    expect(voice.playCalls).toBe(0)
    expect(voice.src).toBe('')

    session.update(INTRO)
    expect(voice.playCalls).toBe(1)
    expect(voice.src).toBe(WELCOME_VOICE_CLIPS[1])
    expect(voice.preload).toBe('none')
    expect(voice.volume).toBe(WELCOME_VOICE_VOLUME)
    await flushMicrotasks()

    session.update({ ...INTRO, stage: 'mode' })
    session.update(INTRO)
    expect(voice.playCalls).toBe(1)
    expect(pick).toHaveBeenCalledTimes(1)
    session.dispose()
  })

  it('defaults to pickWelcomeVoiceClip for its per-visit pick', async () => {
    const voice = new FakeAudio()
    const session = createWelcomeVoiceSession({
      createAudio: () => voice,
      getAmbience: () => null,
      target: new FakeTarget()
    })
    session.update(INTRO)
    await flushMicrotasks()
    expect(WELCOME_VOICE_CLIPS).toContain(voice.src)
    expect(voice.playCalls).toBe(1)
    session.dispose()
  })

  it('never starts or attaches gesture listeners when muted, reconnecting, or bouncing straight out', () => {
    const blocked: Partial<WelcomeVoiceGuardInput>[] = [
      { muted: true },
      { reconnecting: true },
      { destination: 'leave' },
      { destination: null }
    ]
    for (const overrides of blocked) {
      const { session, voice, target, pick } = setupSession()
      session.update({ ...INTRO, ...overrides })
      expect(voice.playCalls).toBe(0)
      expect(voice.src).toBe('')
      expect(pick).not.toHaveBeenCalled()
      expect(target.listenerCount('pointerdown')).toBe(0)
      expect(target.listenerCount('keydown')).toBe(0)
      target.dispatch('pointerdown')
      expect(voice.playCalls).toBe(0)
      session.dispose()
    }
  })

  it('arms one-time pointerdown and keydown fallback on autoplay rejection and plays once on first pointerdown', async () => {
    const { session, voice, target } = setupSession(['reject', 'resolve'])
    session.update(INTRO)
    await flushMicrotasks()

    expect(voice.playCalls).toBe(1)
    expect(target.listenerCount('pointerdown')).toBe(1)
    expect(target.listenerCount('keydown')).toBe(1)

    target.dispatch('pointerdown')
    expect(voice.playCalls).toBe(2)
    expect(target.listenerCount('pointerdown')).toBe(0)
    expect(target.listenerCount('keydown')).toBe(0)
    await flushMicrotasks()

    target.dispatch('pointerdown')
    target.dispatch('keydown')
    session.update({ ...INTRO, stage: 'mode' })
    expect(voice.playCalls).toBe(2)
    session.dispose()
  })

  it('plays once on a first keydown fallback and ignores later gestures', async () => {
    const { session, voice, target } = setupSession(['reject', 'resolve'])
    session.update(INTRO)
    await flushMicrotasks()

    target.dispatch('keydown')
    expect(voice.playCalls).toBe(2)
    expect(target.listenerCount('pointerdown')).toBe(0)
    expect(target.listenerCount('keydown')).toBe(0)

    target.dispatch('pointerdown')
    target.dispatch('keydown')
    await flushMicrotasks()
    voice.emit('ended')
    expect(voice.playCalls).toBe(2)
    session.dispose()
  })

  it('stops after one failed fallback attempt and never replays', async () => {
    const { session, voice, target } = setupSession(['reject', 'reject'])
    session.update(INTRO)
    await flushMicrotasks()

    target.dispatch('pointerdown')
    expect(voice.playCalls).toBe(2)
    await flushMicrotasks()
    expect(target.listenerCount('pointerdown')).toBe(0)
    expect(target.listenerCount('keydown')).toBe(0)

    target.dispatch('pointerdown')
    target.dispatch('keydown')
    session.update(INTRO)
    expect(voice.playCalls).toBe(2)
    session.dispose()
  })

  it('does not arm fallback for a play failure that lands after leaving or muting', async () => {
    const { session, voice, target } = setupSession(['reject'])
    session.update(INTRO)
    session.update({ ...INTRO, destination: 'leave' })
    await flushMicrotasks()

    expect(target.listenerCount('pointerdown')).toBe(0)
    expect(target.listenerCount('keydown')).toBe(0)
    target.dispatch('pointerdown')
    expect(voice.playCalls).toBe(1)
    session.dispose()
  })

  it('cancels a pending fallback when muted or routed straight to the dashboard before the gesture', async () => {
    for (const overrides of [{ muted: true }, { destination: 'leave' as const }, { reconnecting: true }]) {
      const { session, voice, target } = setupSession(['reject', 'resolve'])
      session.update(INTRO)
      await flushMicrotasks()
      expect(target.listenerCount('pointerdown')).toBe(1)

      session.update({ ...INTRO, ...overrides })
      expect(target.listenerCount('pointerdown')).toBe(0)
      expect(target.listenerCount('keydown')).toBe(0)
      target.dispatch('pointerdown')
      target.dispatch('keydown')
      expect(voice.playCalls).toBe(1)
      session.dispose()
    }
  })

  it('dispose during a pending initial play prevents late playback or fallback listeners', async () => {
    const { session, voice, target, ambience } = setupSession(['pending', 'resolve'])
    session.update(INTRO)
    expect(voice.playCalls).toBe(1)
    expect(voice.pending).toHaveLength(1)

    session.dispose()
    expect(voice.pauseCalls).toBeGreaterThanOrEqual(1)
    expect(voice.currentTime).toBe(0)
    expect(voice.listenerCount('ended')).toBe(0)
    expect(voice.listenerCount('error')).toBe(0)

    voice.pending[0].reject(new Error('NotAllowedError'))
    await flushMicrotasks()
    expect(target.listenerCount('pointerdown')).toBe(0)
    expect(target.listenerCount('keydown')).toBe(0)
    target.dispatch('pointerdown')
    expect(voice.playCalls).toBe(1)
    expect(ambience.volume).toBe(0.32)
  })

  it('does not re-duck ambience if a pending play resolves after dispose', async () => {
    const { session, voice, ambience } = setupSession(['pending'])
    session.update(INTRO)
    session.dispose()
    voice.pending[0].resolve()
    await flushMicrotasks()
    expect(ambience.volume).toBe(0.32)
  })

  it('restores ambience if playback errors out mid-clip and never retries', async () => {
    const { session, voice, ambience } = setupSession(['resolve'])
    session.update(INTRO)
    await flushMicrotasks()
    expect(ambience.volume).toBe(WELCOME_AMBIENCE_DUCK_VOLUME)

    voice.emit('error')
    expect(ambience.volume).toBe(0.32)
    session.update(INTRO)
    expect(voice.playCalls).toBe(1)
    session.dispose()
  })

  it('dispose is idempotent, pauses voice, clears every listener, and blocks later gestures', async () => {
    const { session, voice, target } = setupSession(['reject', 'resolve'])
    session.update(INTRO)
    await flushMicrotasks()
    expect(target.listenerCount('pointerdown')).toBe(1)

    session.dispose()
    const pauses = voice.pauseCalls
    session.dispose()
    expect(voice.pauseCalls).toBe(pauses)
    expect(target.listenerCount('pointerdown')).toBe(0)
    expect(target.listenerCount('keydown')).toBe(0)
    expect(voice.listenerCount('ended')).toBe(0)
    expect(voice.listenerCount('error')).toBe(0)

    target.dispatch('pointerdown')
    target.dispatch('keydown')
    session.update(INTRO)
    expect(voice.playCalls).toBe(1)
  })

  it('ducks ambience while the voice clip plays and restores 0.32 on ended', async () => {
    const { session, voice, ambience } = setupSession(['resolve'])
    expect(WELCOME_AMBIENCE_VOLUME).toBe(0.32)
    expect(WELCOME_AMBIENCE_DUCK_VOLUME).toBeLessThan(0.32)

    session.update(INTRO)
    expect(ambience.volume).toBe(0.32)
    await flushMicrotasks()
    expect(ambience.volume).toBe(WELCOME_AMBIENCE_DUCK_VOLUME)

    session.update({ ...INTRO, stage: 'mode' })
    expect(ambience.volume).toBe(WELCOME_AMBIENCE_DUCK_VOLUME)
    expect(voice.playCalls).toBe(1)

    voice.emit('ended')
    expect(ambience.volume).toBe(0.32)

    session.update(INTRO)
    expect(voice.playCalls).toBe(1)
    session.dispose()
  })

  it('ducks a late gesture fallback start and restores ambience on ended', async () => {
    const { session, voice, ambience, target } = setupSession(['reject', 'resolve'])
    session.update(INTRO)
    await flushMicrotasks()
    expect(ambience.volume).toBe(0.32)

    session.update({ ...INTRO, stage: 'mode' })
    target.dispatch('pointerdown')
    await flushMicrotasks()
    expect(voice.playCalls).toBe(2)
    expect(ambience.volume).toBe(WELCOME_AMBIENCE_DUCK_VOLUME)

    voice.emit('ended')
    expect(ambience.volume).toBe(WELCOME_AMBIENCE_VOLUME)
    session.dispose()
  })

  it('stops voice and restores 0.32 if the intro starts bouncing out to the dashboard mid-play', async () => {
    const { session, voice, ambience } = setupSession(['resolve'])
    session.update({ ...INTRO, destination: 'extension' })
    await flushMicrotasks()
    expect(ambience.volume).toBe(WELCOME_AMBIENCE_DUCK_VOLUME)

    session.update({ ...INTRO, destination: 'leave' })
    expect(voice.pauseCalls).toBeGreaterThanOrEqual(1)
    expect(ambience.volume).toBe(0.32)

    session.update(INTRO)
    expect(voice.playCalls).toBe(1)
    session.dispose()
  })

  it('restores ambience to 0.32 when disposed mid-playback', async () => {
    const { session, voice, ambience } = setupSession(['resolve'])
    session.update(INTRO)
    await flushMicrotasks()
    expect(ambience.volume).toBe(WELCOME_AMBIENCE_DUCK_VOLUME)

    session.dispose()
    expect(voice.pauseCalls).toBeGreaterThanOrEqual(1)
    expect(ambience.volume).toBe(0.32)
    expect(() => voice.emit('ended')).not.toThrow()
  })
})
