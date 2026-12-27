'use client'

// One mute for everything Cribble plays. The flags stay where they already
// live (BackgroundMusicProvider and SfxProvider, which persist them for
// Appearance → Sound and /welcome); this only reads and writes both together.

import { useCallback } from 'react'
import { useBackgroundMusic } from '@/components/music/BackgroundMusicProvider'
import { useSfx } from '@/components/sfx/SfxProvider'

// What was already off when the nav muted the rest, so unmuting doesn't start
// music someone had turned off in Settings. Module-level because the rail, the
// top bar and the drawer each mount a toggle. Recorded only while something is
// audible, so restoring it always brings back at least one of the two.
let mutedBefore = { music: false, sfx: false }

export interface NavAudioMute {
  /** True only when nothing can sound: music and interface sounds are off. */
  muted: boolean
  toggle: () => void
}

export function useNavAudioMute(): NavAudioMute {
  const music = useBackgroundMusic()
  const sfx = useSfx()

  // Outside the shell there is no music provider: interface sounds decide.
  const musicMuted = music?.muted ?? true
  const sfxMuted = sfx.muted
  const muted = musicMuted && sfxMuted
  const setMusicMuted = music?.setMuted
  const setSfxMuted = sfx.setMuted

  const toggle = useCallback(() => {
    if (muted) {
      setMusicMuted?.(mutedBefore.music)
      setSfxMuted(mutedBefore.sfx)
      mutedBefore = { music: false, sfx: false }
    } else {
      mutedBefore = { music: musicMuted, sfx: sfxMuted }
      setMusicMuted?.(true)
      setSfxMuted(true)
    }
  }, [muted, musicMuted, sfxMuted, setMusicMuted, setSfxMuted])

  return { muted, toggle }
}
