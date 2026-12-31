'use client'

import { type MouseEvent, type ReactNode, useEffect, useState } from 'react'
import type { LastProvider } from '@/lib/auth/lastProvider'
import type { SignupIntent } from '@/lib/signupIntent'
import { GithubIcon, GoogleIcon, Spinner, XIcon } from './icons'

export type Provider = LastProvider

const PROVIDERS: {
  id: Provider
  label: string
  icon: ReactNode
  className: string
}[] = [
  {
    id: 'github',
    label: 'GitHub',
    icon: <GithubIcon />,
    className: 'bg-white text-black'
  },
  {
    // As prominent as GitHub: Google's sign-in rules ask for no less.
    id: 'google',
    label: 'Google',
    icon: <GoogleIcon />,
    className: 'bg-white text-black'
  },
  {
    id: 'twitter',
    label: 'X',
    icon: <XIcon />,
    className: 'border border-zinc-700 bg-black/30 text-zinc-100 hover:border-zinc-500'
  }
]

function startHref(provider: Provider, intent: SignupIntent | null, invite: string | null) {
  const params = new URLSearchParams()
  if (intent) params.set('intent', intent)
  if (invite) params.set('invite', invite)
  const query = params.toString()
  return `/api/auth/${provider}${query ? `?${query}` : ''}`
}

/** The OAuth entry points. Plain links, so they work from the first paint,
 *  before any script has loaded. */
export function ProviderLinks({
  intent = null,
  invite,
  googleEnabled,
  lastUsed = null
}: {
  intent?: SignupIntent | null
  invite: string | null
  googleEnabled: boolean
  lastUsed?: Provider | null
}) {
  const [opening, setOpening] = useState<Provider | null>(null)

  // Coming back from the provider can restore this page from the back/forward
  // cache with the button still reading "Opening".
  useEffect(() => {
    const reset = () => setOpening(null)
    window.addEventListener('pageshow', reset)
    return () => window.removeEventListener('pageshow', reset)
  }, [])

  const handleClick = (provider: Provider) => (event: MouseEvent) => {
    if (opening) {
      event.preventDefault()
      return
    }
    // A modified click opens elsewhere and leaves this page as it was.
    if (event.metaKey || event.ctrlKey || event.shiftKey) return
    setOpening(provider)
  }

  return (
    <div className="grid gap-2.5">
      {PROVIDERS.filter(({ id }) => id !== 'google' || googleEnabled).map(({ id, label, icon, className }) => {
        const isOpening = opening === id
        const showLastUsed = lastUsed === id && !isOpening
        return (
          <a
            key={id}
            href={startHref(id, intent, invite)}
            onClick={handleClick(id)}
            aria-disabled={opening !== null}
            aria-label={showLastUsed ? `Continue with ${label} (last used)` : undefined}
            className={`lg-focus lg-sheen flex min-h-[48px] w-full items-center justify-center gap-2.5 whitespace-nowrap rounded-xl px-5 text-sm font-semibold transition-[transform,opacity,border-color] duration-200 hover:-translate-y-px active:translate-y-0 active:scale-[0.985] aria-disabled:cursor-wait aria-disabled:opacity-60 ${className}${showLastUsed ? ' lg-has-last' : ''}`}
          >
            {isOpening ? <Spinner /> : icon}
            {isOpening ? `Opening ${label}…` : `Continue with ${label}`}
            {showLastUsed && (
              <span
                aria-hidden="true"
                className={`lg-last-pill${id === 'twitter' ? ' lg-last-pill-on-dark' : ''}`}
              >
                <span className="lg-last-pill-dot" />
                <span className="lg-last-pill-text">Last used</span>
              </span>
            )}
          </a>
        )
      })}
    </div>
  )
}
