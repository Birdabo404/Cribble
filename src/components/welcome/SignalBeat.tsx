'use client'

// FIRST SIGNAL: one prompt, one big button, and a listener that is really
// listening. What it says it caught comes from the extension; the stage only
// moves on when the server has it stored.
import { useEffect, useMemo, useRef, useState } from 'react'
import { BrandIcon } from '@/components/brand/BrandIcon'
import { ButtonLink, IconButton, StatusLine, type StatusKind } from '@/components/ui/controls'
import { BeatFoot } from '@/components/welcome/BeatFoot'
import { IconCheck, IconCopy, IconShuffle } from '@/components/welcome/icons'
import { launchHref, launchPlan, type SignalSurface } from '@/components/welcome/extensionStores'
import type { SignalCatch } from '@/components/welcome/signalState'
import { STARTER_PROMPTS, nextPromptIndex } from '@/components/welcome/starterPrompts'

const COPIED_MS = 1_800
/** Silence after a tool was opened that means something is off. */
const LISTEN_HINT_MS = 25_000
/** A caught signal normally confirms in about a second. */
const CONFIRM_HINT_MS = 10_000

export function SignalBeat({
  topTools,
  caught
}: {
  topTools: string[]
  caught: SignalCatch | null
}) {
  const [promptIndex, setPromptIndex] = useState(0)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const [opened, setOpened] = useState<SignalSurface | null>(null)
  const copyTimer = useRef<number | undefined>(undefined)
  const { lead, others } = useMemo(() => launchPlan(topTools), [topTools])
  const prompt = STARTER_PROMPTS[promptIndex]

  useEffect(() => () => window.clearTimeout(copyTimer.current), [])

  const isCaught = caught !== null
  const isOpened = opened !== null
  const [stalled, setStalled] = useState(false)
  useEffect(() => {
    setStalled(false)
    if (!isCaught && !isOpened) return
    const id = window.setTimeout(
      () => setStalled(true),
      isCaught ? CONFIRM_HINT_MS : LISTEN_HINT_MS
    )
    return () => window.clearTimeout(id)
  }, [isCaught, isOpened])

  const copy = async () => {
    window.clearTimeout(copyTimer.current)
    try {
      await navigator.clipboard.writeText(prompt)
      setCopyState('copied')
      copyTimer.current = window.setTimeout(() => setCopyState('idle'), COPIED_MS)
    } catch {
      setCopyState('failed')
    }
  }

  // The prompt goes to the clipboard on every launch, prefilled or not: if a
  // tool drops it on the way through its own login, paste still works.
  const open = (surface: SignalSurface) => {
    setOpened(surface)
    if (surface.prompt.kind !== 'none') void copy()
  }

  return (
    <>
      <div className="flex flex-col justify-between gap-6 p-5 sm:min-h-[248px] sm:p-6">
        <div className="flex items-start gap-3">
          <p
            key={promptIndex}
            className="ui-rise min-h-[60px] flex-1 text-pretty text-[20px] font-medium leading-[30px] tracking-[-0.012em] text-ui-ink"
          >
            {prompt}
          </p>
          <div className="-mr-2.5 -mt-2 flex shrink-0">
            <IconButton
              label="Another prompt"
              onClick={() => {
                setPromptIndex(nextPromptIndex)
                setCopyState('idle')
              }}
            >
              <IconShuffle size={18} />
            </IconButton>
            <IconButton label="Copy prompt" onClick={() => void copy()}>
              {copyState === 'copied' ? (
                <IconCheck size={18} className="ui-pop text-ui-ok" />
              ) : (
                <IconCopy size={18} />
              )}
            </IconButton>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:flex sm:flex-wrap [&>:first-child]:col-span-2">
          <ButtonLink
            variant="primary"
            href={launchHref(lead, prompt)}
            // On white, because an orange mark would vanish into the button.
            icon={
              <span className="-ml-1.5 flex h-6 w-6 items-center justify-center rounded-md bg-white text-black">
                <BrandIcon id={lead.brand} size={16} />
              </span>
            }
            onClick={() => open(lead)}
          >
            Ask {lead.label}
          </ButtonLink>
          {others.map((surface) => (
            <ButtonLink
              key={surface.id}
              href={launchHref(surface, prompt)}
              icon={<BrandIcon id={surface.brand} size={18} />}
              onClick={() => open(surface)}
            >
              {surface.label}
            </ButtonLink>
          ))}
        </div>
      </div>

      <div className="border-t border-ui-line">
        <BeatFoot
          status={
            <StatusLine
              {...signalStatus(caught, opened)}
              note={
                copyState === 'failed'
                  ? 'Copying is blocked here. Select the prompt above instead.'
                  : signalNote(caught, opened, stalled)
              }
            />
          }
        />
      </div>
      <p role="status" className="sr-only">
        {copyState === 'copied' && 'Prompt copied'}
      </p>
    </>
  )
}

export function signalStatus(
  caught: SignalCatch | null,
  opened: Pick<SignalSurface, 'host'> | null
): { kind: StatusKind; title: string } {
  if (caught) {
    const points = caught.points === null ? 'Counted' : `+${caught.points} points`
    return { kind: 'waiting', title: caught.domain ? `${points} from ${caught.domain}` : points }
  }
  return {
    kind: 'live',
    title: opened ? `Listening for ${opened.host}` : 'Listening for your first signal'
  }
}

export function signalNote(
  caught: SignalCatch | null,
  opened: Pick<SignalSurface, 'label' | 'prompt'> | null,
  stalled: boolean
): string {
  if (caught) {
    return stalled
      ? 'The server hasn’t confirmed it yet. The extension retries every 30 seconds.'
      : 'Finding your place on the leaderboard.'
  }
  if (!opened) return 'Your rank shows up here the moment it lands.'
  if (stalled) {
    return 'Nothing yet. Keep that tab in front for a few seconds, and check that it opened in this browser and not in an app.'
  }
  switch (opened.prompt.kind) {
    case 'prefill':
      return `The prompt is waiting in ${opened.label}. Send it, then come back.`
    case 'paste':
      return `Prompt copied. Paste it into ${opened.label}, send it, then come back.`
    case 'none':
      return `Make something in ${opened.label}, then come back.`
    default: {
      const exhaustive: never = opened.prompt
      return exhaustive
    }
  }
}
