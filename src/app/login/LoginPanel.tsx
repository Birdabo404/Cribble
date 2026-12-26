'use client'

import { useEffect, useLayoutEffect, useState } from 'react'
import { DesktopHandoff, type HandoffLink, type PhoneView } from './DesktopHandoff'
import { formatKey, keyPayload } from './inviteKey'
import { InviteKeyField, type InvitePrefill } from './InviteKeyField'
import { Emph, LoginFrame, Notice } from './LoginFrame'
import { ProviderLinks } from './ProviderLinks'

// Before paint in the browser, so an iPad never shows the desktop panel once
// hydrated; the server has no layout phase and would warn.
const useClientLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

/** iPadOS Safari sends a desktop Mac UA; only touch points give it away. */
function isTouchMac(): boolean {
  return /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1
}

export interface LoginPanelProps {
  /** The server's read of the User-Agent. */
  mobile: boolean
  phoneView: PhoneView
  /** Sent back by an OAuth callback that declined to create an account. */
  returnedFromSignup: boolean
  error: string | null
  prefill: InvitePrefill | null
  handoffLink: HandoffLink
}

export function LoginPanel({
  mobile,
  phoneView,
  returnedFromSignup,
  error,
  prefill,
  handoffLink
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
      lede="Sign in with GitHub or X. New here? The same button creates your account."
    >
      <div className="p-5 sm:p-6">
        {error && <Notice tone="error">{error}</Notice>}
        <ProviderLinks invite={invite} />
      </div>
      {inviteField}
    </LoginFrame>
  )
}
