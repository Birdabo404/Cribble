'use client'

// Sound and Settings, one click away in every nav layout: a labelled row in
// the rail and the drawer, an icon button in the top bar.

import { useSettingsModal } from '@/components/settings/SettingsModalContext'
import { NavIcon } from './NavIcon'
import { NavRowContent, navIconButtonClass, navRowClass, type NavRowHost } from './navChrome'
import { useNavAudioMute } from './useNavAudioMute'

export type NavControlHost = NavRowHost | 'topbar'

export function NavAudioToggle({ host }: { host: NavControlHost }) {
  const { muted, toggle } = useNavAudioMute()
  const icon = <NavIcon name={muted ? 'soundOff' : 'soundOn'} />
  const hint = muted ? 'Unmute sound' : 'Mute sound'
  return (
    <button
      type="button"
      onClick={toggle}
      // The name stays put and aria-pressed carries the state.
      aria-label="Mute sound"
      aria-pressed={muted}
      title={host === 'topbar' ? hint : undefined}
      data-sfx="toggleOff"
      className={host === 'topbar' ? navIconButtonClass() : navRowClass(host)}
    >
      {host === 'topbar' ? (
        icon
      ) : (
        <NavRowContent host={host} icon={icon} label={muted ? 'Muted' : 'Sound'} tip={hint} />
      )}
    </button>
  )
}

export function NavSettingsButton({
  host,
  signedOut = false,
  onOpen
}: {
  host: NavControlHost
  /** Opens on Appearance: Account has nothing to show without a session. */
  signedOut?: boolean
  /** Runs first, so the drawer can put itself away. */
  onOpen?: () => void
}) {
  const { openSettings } = useSettingsModal()
  const icon = <NavIcon name="settings" />
  return (
    <button
      type="button"
      onClick={() => {
        onOpen?.()
        openSettings(signedOut ? 'appearance' : 'account')
      }}
      aria-label="Settings"
      aria-haspopup="dialog"
      title={host === 'topbar' ? 'Settings' : undefined}
      className={host === 'topbar' ? navIconButtonClass() : navRowClass(host)}
    >
      {host === 'topbar' ? icon : <NavRowContent host={host} icon={icon} label="Settings" />}
    </button>
  )
}
