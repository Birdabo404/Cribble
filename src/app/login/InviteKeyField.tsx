'use client'

import {
  type ClipboardEvent,
  Fragment,
  type KeyboardEvent,
  useEffect,
  useRef,
  useState
} from 'react'
import { CheckIcon, ChevronDownIcon, Spinner } from './icons'
import { cleanKeyChars, formatKey, KEY_LENGTH, KEY_PREFIX, keyPayload } from './inviteKey'

export interface InvitePrefill {
  code: string
  /** 'link' opens the field straight away. 'cookie' is left over from an
   *  earlier attempt, so it opens only once the key proves usable. */
  source: 'link' | 'cookie'
}

type Status =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'granted' }
  | { kind: 'rejected' }
  /** Couldn't reach a verdict. The key still travels with the sign-in, and
   *  the OAuth callback settles it. */
  | { kind: 'unverified' }

const CHECK_DELAY_MS = 350

async function checkKey(code: string): Promise<'granted' | 'rejected' | 'unverified'> {
  try {
    const res = await fetch('/api/auth/invite/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code })
    })
    if (!res.ok) return 'unverified'
    const data: { valid?: unknown } = await res.json()
    return data.valid === true ? 'granted' : 'rejected'
  } catch {
    return 'unverified'
  }
}

/**
 * The optional "Have an invite key?" disclosure. Typing or pasting the last
 * character checks the key by itself. This is a courtesy check: the OAuth
 * callback is what consumes a key, and a bad one never blocks a sign-in.
 */
export function InviteKeyField({
  prefill,
  onInvite
}: {
  prefill: InvitePrefill | null
  /** The key to send with the sign-in, or null for none. */
  onInvite: (code: string | null) => void
}) {
  const [open, setOpen] = useState(prefill?.source === 'link')
  const [chars, setChars] = useState<string[]>(() => {
    const payload = prefill ? keyPayload(prefill.code) : ''
    return Array.from({ length: KEY_LENGTH }, (_, i) => payload[i] ?? '')
  })
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [shaking, setShaking] = useState(false)
  const cellRefs = useRef<Array<HTMLInputElement | null>>([])
  // Until the visitor touches the field, a leftover cookie is checked quietly.
  const quietRef = useRef(prefill?.source === 'cookie')

  const payload = chars.join('')
  const rejected = status.kind === 'rejected'

  // Waits for a pause: retyping over a full field passes through seven
  // half-old keys, and each would burn a rate-limited check.
  useEffect(() => {
    const code = formatKey(payload)
    if (!code) return
    let stale = false
    const timer = window.setTimeout(async () => {
      setStatus({ kind: 'checking' })
      const verdict = await checkKey(code)
      if (stale) return
      const quiet = quietRef.current
      quietRef.current = false
      if (verdict === 'rejected') onInvite(null)
      if (verdict === 'rejected' && quiet) {
        setChars(Array(KEY_LENGTH).fill(''))
        setStatus({ kind: 'idle' })
        return
      }
      setShaking(verdict === 'rejected')
      if (verdict === 'granted') setOpen(true)
      setStatus({ kind: verdict })
    }, CHECK_DELAY_MS)
    return () => {
      stale = true
      window.clearTimeout(timer)
    }
  }, [payload, onInvite])

  const focusCell = (index: number) => {
    const cell = cellRefs.current[Math.max(0, Math.min(KEY_LENGTH - 1, index))]
    cell?.focus()
    cell?.select()
  }

  const toggle = () => {
    quietRef.current = false
    setOpen(!open)
    if (!open) {
      const firstEmpty = chars.findIndex((char) => !char)
      // After the fold turns visible; a hidden input can't take focus.
      requestAnimationFrame(() => focusCell(firstEmpty === -1 ? KEY_LENGTH - 1 : firstEmpty))
    }
  }

  const edit = (start: number, text: string) => {
    const next = [...chars]
    if (text === '') next[start] = ''
    for (let i = 0; i < text.length && start + i < KEY_LENGTH; i++) next[start + i] = text[i]
    setChars(next)
    setStatus({ kind: 'idle' })
    onInvite(formatKey(next.join('')))
  }

  const fill = (index: number, raw: string) => {
    const text = keyPayload(raw)
    if (!text) return
    const start = text.length === KEY_LENGTH ? 0 : index
    edit(start, text)
    focusCell(start + text.length)
  }

  const handleChange = (index: number, value: string) => {
    const cleaned = cleanKeyChars(value)
    // More than one character: autofill or an IME paste with no clipboard event.
    if (cleaned.length > 1) return fill(index, value)
    edit(index, cleaned)
    if (cleaned) focusCell(index + 1)
  }

  const handleKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    const move = (to: number) => {
      event.preventDefault()
      focusCell(to)
    }
    if (event.key === 'Backspace' && !chars[index] && index > 0) {
      edit(index - 1, '')
      move(index - 1)
    } else if (event.key === 'ArrowLeft') move(index - 1)
    else if (event.key === 'ArrowRight') move(index + 1)
    else if (event.key === 'Home') move(0)
    else if (event.key === 'End') move(KEY_LENGTH - 1)
  }

  const handlePaste = (index: number, event: ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault()
    fill(index, event.clipboardData.getData('text'))
  }

  return (
    <div className="border-t border-white/[0.08]">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls="invite-key"
        className="lg-focus flex min-h-[48px] w-full items-center justify-between rounded-b-2xl px-5 text-[13px] text-zinc-400 transition-colors hover:text-zinc-100 sm:px-6"
      >
        Have an invite key?
        <span className={`transition-transform duration-300 ${open ? 'rotate-180' : ''}`}>
          <ChevronDownIcon />
        </span>
      </button>

      <div id="invite-key" className="lg-fold" data-open={open}>
        <div>
          <div className="px-5 pb-5 pt-1 sm:px-6 sm:pb-6">
            <div
              role="group"
              aria-label="Invite key"
              aria-describedby="invite-key-status"
              onAnimationEnd={() => setShaking(false)}
              className={`flex items-center gap-1 sm:gap-1.5 ${shaking ? 'lg-shake' : ''}`}
            >
              <span className="flex h-11 shrink-0 select-none items-center rounded-lg border border-zinc-800 bg-black/30 px-2 font-mono text-xs text-zinc-400">
                {KEY_PREFIX}
              </span>
              {chars.map((char, i) => (
                <Fragment key={i}>
                  {i === 4 && <span className="h-px w-2 shrink-0 bg-zinc-700" />}
                  <input
                    ref={(el) => {
                      cellRefs.current[i] = el
                    }}
                    value={char}
                    onChange={(e) => handleChange(i, e.target.value)}
                    onKeyDown={(e) => handleKeyDown(i, e)}
                    onPaste={(e) => handlePaste(i, e)}
                    onFocus={(e) => e.target.select()}
                    maxLength={KEY_LENGTH}
                    inputMode="text"
                    autoCapitalize="characters"
                    autoComplete="off"
                    spellCheck={false}
                    aria-label={`Invite key character ${i + 1} of ${KEY_LENGTH}`}
                    aria-invalid={rejected}
                    style={
                      status.kind === 'granted' ? { animationDelay: `${i * 45}ms` } : undefined
                    }
                    className={`h-11 min-w-0 flex-1 rounded-lg border bg-black/30 text-center font-mono text-base uppercase text-zinc-50 outline-none transition-[border-color,box-shadow] duration-200 focus:ring-1 ${
                      rejected
                        ? 'border-rose-500/50 caret-rose-400 focus:border-rose-400/70 focus:ring-rose-400/30'
                        : `caret-accent focus:border-accent/60 focus:ring-accent/30 ${
                            char ? 'border-zinc-600' : 'border-zinc-800'
                          }`
                    } ${status.kind === 'granted' ? 'lg-cell-granted' : ''}`}
                  />
                </Fragment>
              ))}
            </div>
            <p
              id="invite-key-status"
              role="status"
              className="mt-3 flex min-h-[20px] items-center gap-2 text-xs leading-5 text-zinc-400"
            >
              <KeyStatus status={status} />
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}

function KeyStatus({ status }: { status: Status }) {
  switch (status.kind) {
    case 'idle':
      return 'Optional. You can sign in without one.'
    case 'checking':
      return (
        <>
          <Spinner /> Checking key
        </>
      )
    case 'granted':
      return (
        <span className="flex items-center gap-2 text-accent">
          <CheckIcon /> Key accepted. It applies when you continue.
        </span>
      )
    case 'rejected':
      return (
        <span className="text-rose-400">
          That key is invalid, expired or used up. You can still sign in without it.
        </span>
      )
    case 'unverified':
      return 'Could not check the key right now. If it is valid, it still applies when you continue.'
    default: {
      const exhaustive: never = status
      return exhaustive
    }
  }
}
