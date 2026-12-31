'use client'

// Everything the story can be heard doing: the soundtrack, and three short
// cues borrowed from the site's own synthesized palette. One mute covers both.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MUSIC_MUTED_KEY } from '@/lib/backgroundMusic'
import { SFX_MUTED_KEY, parseStoredSfxMuted, scheduleSfx, type SfxName } from '@/lib/sfx'
import { welcomeMotionReduced } from '@/components/welcome/welcomeMotion'
import { createWrapAudio, type WrapAudio } from './wrapAudio'

export type WrapCue = 'start' | 'turn' | 'reveal'

const CUE_SFX: Record<WrapCue, SfxName> = { start: 'open', turn: 'tapSoft', reveal: 'toggleOn' }
const CUE_GAIN = 0.4

function browserStorage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function cuesMuted(): boolean {
  try {
    return parseStoredSfxMuted(browserStorage()?.getItem(SFX_MUTED_KEY) ?? null)
  } catch {
    return false
  }
}

/** The build knows whether the mp3 exists. Asking for a missing file would
 *  print a 404 in the console, so ask the build first. */
async function trackAvailable(): Promise<boolean> {
  const response = await fetch('/wrapped/2026/soundtrack.json')
  if (!response.ok) return false
  const body: unknown = await response.json()
  return typeof body === 'object' && body !== null && 'available' in body && body.available === true
}

export interface WrapSound {
  muted: boolean
  toggleMuted: () => void
  play: () => void
  finish: () => void
  cue: (name: WrapCue) => void
}

export function useWrapSound(): WrapSound {
  const audioRef = useRef<WrapAudio | null>(null)
  const contextRef = useRef<AudioContext | null>(null)
  const [muted, setMuted] = useState(true)

  useEffect(() => {
    const audio = createWrapAudio({
      createTrack: () => new Audio(),
      storage: browserStorage(),
      motionReduced: welcomeMotionReduced,
      trackAvailable
    })
    audioRef.current = audio
    setMuted(audio.muted)

    const onStorage = (event: StorageEvent) => {
      if (event.key === MUSIC_MUTED_KEY) setMuted(audio.syncStored(event.newValue))
      if (event.key === null) setMuted(audio.syncStored(null))
    }
    const onVisibility = () => audio.setHidden(document.hidden)
    window.addEventListener('storage', onStorage)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('storage', onStorage)
      document.removeEventListener('visibilitychange', onVisibility)
      audio.dispose()
      audioRef.current = null
      void contextRef.current?.close().catch(() => {})
      contextRef.current = null
    }
  }, [])

  const cue = useCallback((name: WrapCue) => {
    const audio = audioRef.current
    if (!audio || audio.muted || cuesMuted() || typeof AudioContext === 'undefined') return
    const context = (contextRef.current ??= new AudioContext())
    const sound = () => {
      const gain = context.createGain()
      gain.gain.value = CUE_GAIN
      gain.connect(context.destination)
      const seconds = scheduleSfx(CUE_SFX[name], context, gain, context.currentTime + 0.005)
      window.setTimeout(() => gain.disconnect(), seconds * 1_000 + 200)
    }
    audio.duck()
    if (context.state === 'running') sound()
    else void context.resume().then(sound, () => {})
  }, [])

  const toggleMuted = useCallback(() => {
    if (audioRef.current) setMuted(audioRef.current.toggleMuted())
  }, [])
  const play = useCallback(() => audioRef.current?.play(), [])
  const finish = useCallback(() => audioRef.current?.finish(), [])

  return useMemo(
    () => ({ muted, toggleMuted, play, finish, cue }),
    [muted, toggleMuted, play, finish, cue]
  )
}
