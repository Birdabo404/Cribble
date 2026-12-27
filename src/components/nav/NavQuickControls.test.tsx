// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BackgroundMusicProvider,
  useBackgroundMusic
} from '@/components/music/BackgroundMusicProvider'
import { SettingsModalProvider, useSettingsModal } from '@/components/settings/SettingsModalContext'
import { SfxProvider, useSfx } from '@/components/sfx/SfxProvider'
import { readWelcomeAudioMuted } from '@/components/welcome/welcomeAudio'
import { MUSIC_MUTED_KEY } from '@/lib/backgroundMusic'
import { SFX_MUTED_KEY } from '@/lib/sfx'
import { NavAudioToggle, NavSettingsButton } from './NavQuickControls'

vi.mock('next/navigation', () => ({ usePathname: () => '/leaderboard' }))

class SilentAudio extends EventTarget {
  preload = ''
  src = ''
  volume = 1
  currentTime = 0
  play = () => Promise.resolve()
  pause = () => {}
}

let host: HTMLDivElement
let root: Root
/** The same contexts Appearance → Sound writes to. */
let settings: {
  music: ReturnType<typeof useBackgroundMusic>
  sfx: ReturnType<typeof useSfx>
  section: string | null
}

function Probe() {
  settings = {
    music: useBackgroundMusic(),
    sfx: useSfx(),
    section: useSettingsModal().section
  }
  return null
}

const render = (ui: ReactNode) =>
  act(() => root.render(<SettingsModalProvider>{ui}</SettingsModalProvider>))
const renderShell = (ui: ReactNode) =>
  render(
    <BackgroundMusicProvider>
      <SfxProvider>
        {ui}
        <Probe />
      </SfxProvider>
    </BackgroundMusicProvider>
  )
const buttons = () => Array.from(host.querySelectorAll<HTMLButtonElement>('button'))
const click = (button: HTMLButtonElement) => act(() => button.click())
const pressed = () => buttons().map((button) => button.getAttribute('aria-pressed'))
const stored = () => [localStorage.getItem(MUSIC_MUTED_KEY), localStorage.getItem(SFX_MUTED_KEY)]

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('Audio', SilentAudio)
  localStorage.clear()
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

describe('NavAudioToggle', () => {
  it('silences music and interface sounds together, in every layout at once', () => {
    renderShell(
      <>
        <NavAudioToggle host="rail" />
        <NavAudioToggle host="topbar" />
        <NavAudioToggle host="drawer" />
      </>
    )
    expect(pressed()).toEqual(['false', 'false', 'false'])
    expect(buttons()[2].textContent).toBe('Sound')

    click(buttons()[1])
    expect(pressed()).toEqual(['true', 'true', 'true'])
    expect(buttons()[2].textContent).toBe('Muted')
    expect(settings.music?.muted).toBe(true)
    expect(settings.sfx.muted).toBe(true)
    expect(stored()).toEqual(['1', '1'])
    expect(readWelcomeAudioMuted(localStorage)).toBe(true)

    click(buttons()[0])
    expect(pressed()).toEqual(['false', 'false', 'false'])
    expect(stored()).toEqual(['0', '0'])
    expect(readWelcomeAudioMuted(localStorage)).toBe(false)
  })

  it('follows changes made in Settings', () => {
    renderShell(<NavAudioToggle host="rail" />)
    act(() => settings.music?.setMuted(true))
    expect(pressed()).toEqual(['false']) // interface sounds still play
    act(() => settings.sfx.setMuted(true))
    expect(pressed()).toEqual(['true'])
    act(() => settings.sfx.setVolume(0.4)) // raising a volume unmutes it
    expect(pressed()).toEqual(['false'])
  })

  it('does not start music that was off before the mute', () => {
    localStorage.setItem(MUSIC_MUTED_KEY, '1')
    renderShell(<NavAudioToggle host="rail" />)
    click(buttons()[0])
    expect(stored()).toEqual(['1', '1'])
    click(buttons()[0])
    expect(stored()).toEqual(['1', '0'])
  })

  it('turns both back on when the page loaded muted', () => {
    localStorage.setItem(MUSIC_MUTED_KEY, '1')
    localStorage.setItem(SFX_MUTED_KEY, '1')
    renderShell(<NavAudioToggle host="rail" />)
    expect(pressed()).toEqual(['true'])
    click(buttons()[0])
    expect(stored()).toEqual(['0', '0'])
  })

  it('works on interface sounds alone when there is no music provider', () => {
    render(
      <SfxProvider>
        <NavAudioToggle host="topbar" />
        <Probe />
      </SfxProvider>
    )
    expect(settings.music).toBeNull()
    expect(pressed()).toEqual(['false'])
    click(buttons()[0])
    expect(pressed()).toEqual(['true'])
    click(buttons()[0])
    expect(pressed()).toEqual(['false'])
  })
})

describe('NavSettingsButton', () => {
  it('opens Settings in place, after letting its host close', () => {
    const onOpen = vi.fn()
    renderShell(<NavSettingsButton host="drawer" onOpen={onOpen} />)
    click(buttons()[0])
    expect(onOpen).toHaveBeenCalledOnce()
    expect(settings.section).toBe('account')
  })

  it('opens on Appearance when signed out', () => {
    renderShell(<NavSettingsButton host="topbar" signedOut />)
    click(buttons()[0])
    expect(settings.section).toBe('appearance')
  })
})
