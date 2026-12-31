'use client'

import { type ReactNode, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import type { QrMatrix } from '@/lib/qrMatrix'
import { ArrowLeftIcon, CheckIcon, ChevronRightIcon, CopyIcon, ShareIcon } from './icons'
import { Emph, LoginFrame, Notice } from './LoginFrame'
import { ProviderLinks, type Provider } from './ProviderLinks'

export type PhoneView = 'handoff' | 'signin' | 'tokens'

export interface HandoffLink {
  url: string
  /** The invite the link carries, if any. */
  invite: string | null
  qr: QrMatrix
}

const COPIED_MS = 2_000

/** /login on a phone, keeping any invite as the visitor moves between views. */
function viewHref(view: PhoneView, invite: string | null): string {
  const params = new URLSearchParams()
  if (view !== 'handoff') params.set('view', view)
  if (invite) params.set('invite', invite)
  const query = params.toString()
  return `/login${query ? `?${query}` : ''}`
}

/**
 * /login on a phone. Browser tracking needs a desktop extension, so the
 * default is getting the visitor to their laptop. The two things that do work
 * here, signing back in and tokens-only signup, are one tap away.
 */
export function DesktopHandoff({
  view,
  link,
  invite,
  inviteField,
  returnedFromSignup,
  error,
  googleEnabled,
  lastUsed = null
}: {
  view: PhoneView
  link: HandoffLink
  /** The key to send with a sign-in started here. */
  invite: string | null
  inviteField: ReactNode
  returnedFromSignup: boolean
  error: string | null
  googleEnabled: boolean
  lastUsed?: Provider | null
}) {
  // Switching views removes the link that was tapped, and focus with it.
  const titleRef = useRef<HTMLHeadingElement>(null)
  const shownView = useRef(view)
  useEffect(() => {
    if (shownView.current === view) return
    shownView.current = view
    titleRef.current?.focus()
  }, [view])

  const errorNotice = error && <Notice tone="error">{error}</Notice>

  switch (view) {
    case 'handoff':
      return (
        <LoginFrame
          titleRef={titleRef}
          title={
            <>
              continue on your <Emph>laptop</Emph>.
            </>
          }
          lede="Browser tracking runs in desktop Chrome or Firefox, and your spot is claimed when you sign in there."
        >
          <div className="p-5">
            {errorNotice}
            {returnedFromSignup && (
              <Notice tone="info">
                That login has no Cribble account yet, and we did not create one on this
                phone. Open the link on your laptop to sign up.
              </Notice>
            )}
            <SendLink link={link} />
          </div>
          <nav aria-label="Other ways in" className="border-t border-white/[0.08]">
            <PathLink
              href={viewHref('signin', link.invite)}
              question="Already have an account?"
              action="Sign in"
            />
            <PathLink
              href={viewHref('tokens', link.invite)}
              question="Only tracking AI tokens?"
              action="Sign up on phone"
            />
          </nav>
        </LoginFrame>
      )
    case 'signin':
      return (
        <LoginFrame
          titleRef={titleRef}
          title={
            <>
              welcome <Emph>back</Emph>.
            </>
          }
          lede="Your stats, profile and the leaderboard all work on your phone. New accounts start on a laptop."
        >
          <div className="p-5">
            {errorNotice}
            <ProviderLinks intent="existing" invite={invite} googleEnabled={googleEnabled} lastUsed={lastUsed} />
          </div>
          <BackLink invite={link.invite} />
        </LoginFrame>
      )
    case 'tokens':
      return (
        <LoginFrame
          titleRef={titleRef}
          title={
            <>
              count your <Emph>tokens</Emph>.
            </>
          }
          lede="Tracks what Claude Code, Codex and Cursor burn. No browser extension; you connect the CLI on your computer after signing up."
        >
          <div className="p-5">
            {errorNotice}
            <ProviderLinks intent="tokens_only" invite={invite} googleEnabled={googleEnabled} lastUsed={lastUsed} />
          </div>
          {inviteField}
          <BackLink invite={link.invite} />
        </LoginFrame>
      )
    default: {
      const exhaustive: never = view
      return exhaustive
    }
  }
}

function SendLink({ link }: { link: HandoffLink }) {
  // Assumed until proven otherwise: phones nearly all have it, and adding the
  // button after hydration would shift the panel.
  const [canShare, setCanShare] = useState(true)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const resetTimer = useRef<number | undefined>(undefined)

  useEffect(() => {
    setCanShare(typeof navigator.share === 'function')
    return () => window.clearTimeout(resetTimer.current)
  }, [])

  const copy = async () => {
    window.clearTimeout(resetTimer.current)
    try {
      await navigator.clipboard.writeText(link.url)
      setCopyState('copied')
      resetTimer.current = window.setTimeout(() => setCopyState('idle'), COPIED_MS)
    } catch {
      setCopyState('failed')
    }
  }

  const share = async () => {
    try {
      await navigator.share({ title: 'Cribble', url: link.url })
    } catch {
      // Dismissing the share sheet rejects too, and needs no message.
    }
  }

  const copied = copyState === 'copied'

  return (
    <div className="flex flex-col items-center">
      {/* Literal black on white in both themes: scanners need the contrast. */}
      <svg
        viewBox={`0 0 ${link.qr.size} ${link.qr.size}`}
        role="img"
        aria-label={`QR code for ${link.url}`}
        shapeRendering="crispEdges"
        className="h-44 w-44 rounded-xl"
        style={{ background: '#ffffff' }}
      >
        <path d={link.qr.path} fill="#000000" />
      </svg>

      <p className="mt-3 max-w-full select-all break-all text-center font-mono text-[13px] text-zinc-200">
        {link.url.replace(/^https?:\/\//, '')}
      </p>
      {link.invite && (
        <p className="mt-1 text-xs text-zinc-400">Your invite key is included.</p>
      )}

      <div className={`mt-4 grid w-full gap-2.5 ${canShare ? 'grid-cols-2' : ''}`}>
        <button
          type="button"
          onClick={() => void copy()}
          className="lg-focus flex min-h-[48px] items-center justify-center gap-2.5 rounded-xl bg-white px-4 text-sm font-semibold text-black transition-transform duration-200 active:scale-[0.97]"
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
          {copied ? 'Copied' : 'Copy link'}
        </button>
        {canShare && (
          <button
            type="button"
            onClick={() => void share()}
            className="lg-focus flex min-h-[48px] items-center justify-center gap-2.5 rounded-xl border border-zinc-700 bg-black/30 px-4 text-sm font-semibold text-zinc-100 transition-[transform,border-color] duration-200 hover:border-zinc-500 active:scale-[0.97]"
          >
            <ShareIcon />
            Share
          </button>
        )}
      </div>
      <p role="status" className={copyState === 'failed' ? 'mt-3 text-xs text-zinc-400' : 'sr-only'}>
        {copied && 'Link copied'}
        {copyState === 'failed' && 'Copying is blocked here. Press and hold the link instead.'}
      </p>
    </div>
  )
}

function PathLink({
  href,
  question,
  action
}: {
  href: string
  question: string
  action: string
}) {
  return (
    <Link
      href={href}
      className="lg-focus flex min-h-[52px] items-center justify-between gap-3 border-b border-white/[0.08] px-5 text-[13px] text-zinc-400 transition-colors last:rounded-b-2xl last:border-b-0 hover:bg-white/[0.03] active:bg-white/[0.05]"
    >
      {question}
      <span className="flex items-center gap-1.5 whitespace-nowrap font-semibold text-zinc-100">
        {action}
        <ChevronRightIcon />
      </span>
    </Link>
  )
}

function BackLink({ invite }: { invite: string | null }) {
  return (
    <Link
      href={viewHref('handoff', invite)}
      className="lg-focus flex min-h-[48px] items-center gap-2 rounded-b-2xl border-t border-white/[0.08] px-5 text-[13px] text-zinc-400 transition-colors hover:text-zinc-100"
    >
      <ArrowLeftIcon />
      Continue on your laptop instead
    </Link>
  )
}
