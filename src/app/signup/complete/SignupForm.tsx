'use client'

import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Button, StatusMark } from '@/components/ui/controls'
import { IconCheck, IconGraduationCap } from '@/components/welcome/icons'
import { DISPLAY_NAME_MAX, HANDLE_MAX, HANDLE_MIN, handleProblem } from '@/lib/auth/signupRules'

const TYPING_PAUSE_MS = 300

type HandleCheck = 'none' | 'checking' | 'available' | 'unavailable'

/** Whether a handle is free, asked whenever typing pauses. A check that
 *  fails reads as none: the form still submits, and that checks again. */
function useHandleCheck(handle: string): HandleCheck {
  const [answer, setAnswer] = useState<{ handle: string; check: HandleCheck } | null>(null)
  const wellFormed = handleProblem(handle) === null

  useEffect(() => {
    if (!wellFormed) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      const available = await fetch(
        `/api/auth/google/handle?handle=${encodeURIComponent(handle)}`,
        { signal: controller.signal }
      )
        .then(async (response) => (response.ok ? (await response.json()).available : null))
        .catch(() => null)
      if (controller.signal.aborted) return
      const check = available === null ? 'none' : available ? 'available' : 'unavailable'
      setAnswer({ handle, check })
    }, TYPING_PAUSE_MS)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [handle, wellFormed])

  if (!wellFormed) return 'none'
  return answer?.handle === handle ? answer.check : 'checking'
}

export function SignupForm({
  suggestion,
  name: googleName,
  school
}: {
  /** A free handle to start from, or '' when none could be made. */
  suggestion: string
  name: string
  /** The academic domain Google verified, if any. */
  school: string | null
}) {
  const [handle, setHandle] = useState(suggestion)
  const [name, setName] = useState(googleName)
  const [creating, setCreating] = useState(false)
  // What the last submit was refused for. About the handle it was sent with,
  // or, with none, about the submit itself.
  const [refusal, setRefusal] = useState<{ message: string; handle?: string } | null>(null)
  const handleRef = useRef<HTMLInputElement>(null)
  const check = useHandleCheck(handle)

  // Too short is where everyone starts typing, so only a submit calls it wrong.
  const problem = handle.length < HANDLE_MIN ? null : handleProblem(handle)
  const handleError =
    (refusal?.handle === handle && refusal.message) ||
    problem ||
    (check === 'unavailable' && "That handle isn't available. Try another.") ||
    null

  const refuse = (message: string, field?: string) => {
    setRefusal({ message, handle: field === 'handle' ? handle : undefined })
    setCreating(false)
    if (field === 'handle') handleRef.current?.focus()
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (creating) return
    const invalid = handleProblem(handle)
    if (invalid) return refuse(invalid, 'handle')

    setCreating(true)
    setRefusal(null)
    try {
      const response = await fetch('/api/auth/google/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ handle, name })
      })
      const { redirect, error, field } = await response.json()
      if (!redirect) return refuse(error, field)
      // Replaced, so Back doesn't return to a form that is already used up.
      // Still "creating" until the next page takes over.
      window.location.replace(redirect)
    } catch {
      refuse("We couldn't reach Cribble. Check your connection and try again.")
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="ui-card mt-8 p-5 sm:p-6">
      <label htmlFor="handle" className="ui-heading block">
        Handle
      </label>
      <div className="relative mt-2">
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-[16px] text-ui-ink-3"
        >
          @
        </span>
        <input
          ref={handleRef}
          id="handle"
          value={handle}
          onChange={(event) => setHandle(event.target.value.replace(/^@+/, ''))}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-describedby="handle-note"
          aria-invalid={handleError !== null}
          className="ui-field w-full pl-[30px] pr-10 text-[16px]"
        />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex w-5 items-center justify-center">
          {handleError ? (
            <StatusMark kind="problem" />
          ) : check === 'checking' ? (
            <StatusMark kind="waiting" />
          ) : check === 'available' ? (
            <StatusMark kind="done" />
          ) : null}
        </span>
      </div>
      <p
        id="handle-note"
        role="status"
        className={`ui-small mt-1.5 ${handleError ? 'text-ui-accent-text' : ''}`}
      >
        {handleError ??
          (check === 'available'
            ? `@${handle} is available.`
            : `${HANDLE_MIN} to ${HANDLE_MAX} letters, numbers, _ or -.`)}
      </p>

      <label className="mt-5 block">
        <span className="ui-heading block">Display name</span>
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Same as your handle"
          autoComplete="name"
          maxLength={DISPLAY_NAME_MAX}
          className="ui-field mt-2 w-full px-3.5 text-[16px] placeholder:text-ui-ink-3"
        />
      </label>

      {school && (
        <div className="mt-5 flex items-center gap-3 border-t border-ui-line pt-5">
          <IconGraduationCap size={22} className="shrink-0 text-ui-ink-2" />
          <div className="min-w-0 flex-1">
            <p className="ui-heading break-words">{school}</p>
            <p className="ui-small">School email, verified by Google</p>
          </div>
          <IconCheck size={18} className="shrink-0 text-ui-ok" />
        </div>
      )}

      {refusal && refusal.handle === undefined && (
        <p role="alert" className="ui-small mt-5 text-ui-accent-text">
          {refusal.message}
        </p>
      )}
      <Button type="submit" variant="primary" disabled={creating} className="mt-6 w-full">
        {creating ? 'Creating your account…' : 'Create account'}
      </Button>
    </form>
  )
}
