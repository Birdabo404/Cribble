'use client'

import { useEffect, useLayoutEffect, useState } from 'react'
import { isTouchMac } from '@/lib/mobileUserAgent'
import { DesktopHandoff, type HandoffLink, type PhoneView } from './DesktopHandoff'
import { formatKey, keyPayload } from './inviteKey'
import { InviteKeyField, type InvitePrefill } from './InviteKeyField'
import { Emph, LoginFrame, Notice } from './LoginFrame'
import { ProviderLinks, type Provider } from './ProviderLinks'

// Before paint in the browser, so an iPad never shows the desktop panel once
// hydrated; the server has no layout phase and would warn.
const useClientLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

export interface LoginPanelProps {
  /** The server's read of the User-Agent. */
  mobile: boolean
  phoneView: PhoneView
  /** Sent back by an OAuth callback that declined to create an account. */
  returnedFromSignup: boolean
  error: string | null
  prefill: InvitePrefill | null
  handoffLink: HandoffLink
  /** Off until the deployment has Google credentials. */
  googleEnabled: boolean
  /** Provider from a previous completed sign-in, if any. */
  lastUsed?: Provider | null
}

export function LoginPanel({
  mobile,
  phoneView,
  returnedFromSignup,
  error,
  prefill,
  handoffLink,
  googleEnabled,
  lastUsed = null
}: LoginPanelProps) {
  const [handoff, setHandoff] = useState(mobile)
  // Travels even before the key has been checked: the callback ignores a bad
  // one, and waiting would drop a good one from a quick click.
  const [invite, setInvite] = useState<string | null>(() =>
    prefill ? formatKey(keyPayload(prefill.code)) : null
  )

  useClientLayoutEffect(() => {
    if (isTouchMac()) setHandoff(true)
  }, [])

  const inviteField = <InviteKeyField prefill={prefill} onInvite={setInvite} />

  if (handoff) {
    return (
      <DesktopHandoff
        view={phoneView}
        link={handoffLink}
        invite={invite}
        inviteField={inviteField}
        returnedFromSignup={returnedFromSignup}
        error={error}
        googleEnabled={googleEnabled}
        lastUsed={lastUsed}
      />
    )
  }

  return (
    <LoginFrame
      title={
        <>
          join the <Emph>grind</Emph>.
        </>
      }
      lede="Pick how you sign in. If you're new, that creates your account."
    >
      <div className="p-5 sm:p-6">
        {error && <Notice tone="error">{error}</Notice>}
        <ProviderLinks invite={invite} googleEnabled={googleEnabled} lastUsed={lastUsed} />
      </div>
      {inviteField}
    </LoginFrame>
  )
}
