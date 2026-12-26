'use client'

// One-time "tracking is desktop-only" notice for phone users, mounted by
// ExtensionGate. Purely informational — evaluateExtensionGate already lets
// non-capable browsers straight through — so there is deliberately no
// store CTA here (it would be a dead link on this device): the same link
// to a laptop the /welcome handoff offers, in the same card. Under `sm` it
// docks to the bottom edge as a safe-area-padded sheet.

import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { SendToLaptop } from '@/components/extension/SendToLaptop'
import { Button, IconButton } from '@/components/ui/controls'
import { IconX } from '@/components/welcome/icons'
import { installableBrowserNames } from '@/lib/extensionInstall'

// Build-time constants behind it, so module scope is safe.
const BROWSER_NAMES = installableBrowserNames()

export function MobileExtensionModal({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // Portaled to <body>: nav chrome uses backdrop-filter, which would trap
  // a fixed overlay inside it. z-[80] sits on the app's modal layer, same
  // as PremiumWelcomeModal / EditProfileModal.
  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="desktop-only-title"
    >
      <div className="absolute inset-0 bg-black/60" onClick={onClose} aria-hidden />
      <div className="ui-rise ui-card relative w-full max-w-md rounded-b-none px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 sm:rounded-b-2xl">
        <div className="-mr-2.5 flex items-center justify-between gap-3">
          <h2 id="desktop-only-title" className="ui-heading text-[17px]">
            Tracking runs on your laptop
          </h2>
          <IconButton label="Close" onClick={onClose}>
            <IconX size={18} />
          </IconButton>
        </div>
        <p className="ui-small mb-4 mt-1">
          The extension needs desktop {BROWSER_NAMES}. Your stats, the leaderboard and your
          profile all work here.
        </p>
        {/* The dashboard, not /welcome: a laptop that already has the
            extension goes straight in, and one that doesn't is sent to the
            install step by the gate. */}
        <SendToLaptop path="/dashboard" />
        <Button className="mt-2.5 w-full" onClick={onClose}>
          Continue on this phone
        </Button>
      </div>
    </div>,
    document.body
  )
}
