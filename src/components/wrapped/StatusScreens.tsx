'use client'

// Everything /wrapped can show that is not a story. One compact column.

import type { ReactNode } from 'react'
import Link from 'next/link'
import { Button, StatusMark } from '@/components/ui/controls'
import { IconForward } from './icons'

const PRIMARY = 'ui-press ui-btn ui-btn-primary'

function Screen({
  title,
  body,
  children
}: {
  title: string
  body: ReactNode
  children: ReactNode
}) {
  return (
    <main className="ui-page flex min-h-[100dvh] flex-col px-5 pb-[max(24px,env(safe-area-inset-bottom))] pt-[max(20px,env(safe-area-inset-top))]">
      <Link href="/" aria-label="Cribble home" className="ui-press -ml-1.5 flex h-11 w-11 items-center justify-center rounded-[10px]">
        {/* eslint-disable-next-line @next/next/no-img-element -- small static brand mark */}
        <img src="/brand/cribble-mark.png" alt="" width={28} height={28} />
      </Link>
      <div className="ui-rise mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-center pb-16">
        <h1 className="ui-title">{title}</h1>
        <p className="ui-body mt-3">{body}</p>
        <div className="mt-7">{children}</div>
      </div>
    </main>
  )
}

export function LoadingScreen() {
  return (
    <main className="ui-page flex h-[100dvh] items-center justify-center">
      <p role="status" className="flex items-center gap-3 text-[13px] leading-5 text-ui-ink-2">
        <StatusMark kind="waiting" />
        Counting the days
      </p>
    </main>
  )
}

export function SignedOutScreen() {
  return (
    <Screen
      title="Your 2026 on Cribble"
      body="Hours, tools, streaks and tokens, played back in about a minute. Sign in to see yours."
    >
      <Link href="/login?next=/wrapped/2026" className={PRIMARY}>
        Sign in
      </Link>
    </Screen>
  )
}

export function NotFoundScreen() {
  return (
    <Screen
      title="Wrap not found"
      body="Nobody on Cribble has this handle, or they keep their stats private."
    >
      <Link href="/wrapped/2026" className={PRIMARY}>
        See your own 2026
      </Link>
    </Screen>
  )
}

export function ErrorScreen({ onRetry }: { onRetry: () => void }) {
  return (
    <Screen title="The wrap did not load" body="The numbers are safe. The connection was not.">
      <Button variant="primary" onClick={onRetry}>
        Try again
      </Button>
    </Screen>
  )
}

const SETUP = [
  {
    href: '/welcome',
    title: 'Add the Chrome extension',
    note: 'Counts your time across ChatGPT, Claude and the rest.'
  },
  {
    href: '/dashboard',
    title: 'Connect the CLI',
    note: 'Counts tokens from your coding agents.'
  }
]

/** Nothing tracked yet. `username` is set when it is someone else's wrap. */
export function EmptyScreen({ username }: { username: string | null }) {
  if (username) {
    return (
      <Screen
        title="Nothing to wrap yet"
        body={`@${username} is on Cribble but has no tracked days in 2026. Check back once they have been at it a while.`}
      >
        <Link href="/wrapped/2026" className={PRIMARY}>
          Get your 2026 wrap
        </Link>
      </Screen>
    )
  }
  return (
    <Screen
      title="Your wrap starts with day one"
      body="Nothing is tracked for 2026 yet. Set up either of these and the first day shows up here on its own."
    >
      <ul className="border-t border-ui-line">
        {SETUP.map((item) => (
          <li key={item.href} className="border-b border-ui-line">
            <Link href={item.href} className="ui-press flex min-h-[72px] items-center gap-4 rounded-[10px] py-3">
              <span className="min-w-0 flex-1">
                <span className="ui-heading block">{item.title}</span>
                <span className="ui-small block">{item.note}</span>
              </span>
              <span className="text-ui-ink-3">
                <IconForward />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Screen>
  )
}
