'use client'

// The bar across the top of the story: progress, whose wrap it is, controls.

import { useRef, type ReactNode } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import type { WrapData } from '@/lib/wrapped/types'
import {
  IconBack,
  IconForward,
  IconPause,
  IconPlay,
  IconSoundOff,
  IconSoundOn
} from './icons'
import { WrapAvatar } from './WrapAvatar'

function Segment({
  state,
  holdMs,
  running,
  onDone
}: {
  state: 'done' | 'current' | 'ahead'
  /** Null when this segment does not run down by itself. */
  holdMs: number | null
  running: boolean
  onDone: () => void
}) {
  const fillRef = useRef<HTMLSpanElement>(null)
  const tweenRef = useRef<gsap.core.Tween | null>(null)
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone
  const timed = state === 'current' && holdMs !== null

  useGSAP(
    () => {
      if (!timed || holdMs === null) return
      tweenRef.current = gsap.fromTo(
        fillRef.current,
        { scaleX: 0 },
        {
          scaleX: 1,
          duration: holdMs / 1_000,
          ease: 'none',
          paused: true,
          onComplete: () => onDoneRef.current()
        }
      )
      return () => {
        tweenRef.current = null
      }
    },
    { dependencies: [timed, holdMs], revertOnUpdate: true }
  )
  useGSAP(
    () => {
      tweenRef.current?.paused(!running)
    },
    { dependencies: [running, timed, holdMs] }
  )

  return (
    <span className="h-[3px] flex-1 overflow-hidden rounded-full bg-ui-line-strong/60">
      <span
        ref={fillRef}
        className="block h-full origin-left bg-ui-ink"
        style={{ transform: `scaleX(${state === 'done' || (state === 'current' && !timed) ? 1 : 0})` }}
      />
    </span>
  )
}

function ChromeButton({
  label,
  pressed,
  onClick,
  className = '',
  children
}: {
  label: string
  pressed?: boolean
  onClick: () => void
  className?: string
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      onClick={onClick}
      className={`ui-press ui-icon-btn ${className}`}
    >
      {children}
    </button>
  )
}

/** Touch has the whole screen for this; a keyboard still gets the buttons. */
const DESKTOP_ONLY =
  'max-md:pointer-events-none max-md:absolute max-md:right-24 max-md:bg-ui-surface max-md:opacity-0 max-md:focus-visible:opacity-100'

export function StoryChrome({
  data,
  index,
  count,
  holdMs,
  hint,
  running,
  paused,
  dimmed,
  muted,
  onAdvance,
  onBack,
  onForward,
  onTogglePause,
  onToggleMuted
}: {
  data: WrapData
  /** -1 on the entry screen, which only offers sound. */
  index: number
  count: number
  holdMs: number | null
  /** Said once when the pages do not turn themselves. */
  hint: string | null
  running: boolean
  paused: boolean
  dimmed: boolean
  muted: boolean
  onAdvance: () => void
  onBack: () => void
  onForward: () => void
  onTogglePause: () => void
  onToggleMuted: () => void
}) {
  const started = index >= 0
  return (
    <header
      className={`relative z-10 shrink-0 transition-opacity duration-150 ease-out ${dimmed ? 'opacity-25' : ''}`}
    >
      <div
        role="progressbar"
        aria-label="Story progress"
        aria-valuemin={1}
        aria-valuemax={count}
        aria-valuenow={Math.max(1, index + 1)}
        aria-hidden={!started}
        className={`flex gap-1 ${started ? '' : 'invisible'}`}
      >
        {Array.from({ length: count }, (_, i) => {
          const state = i < index ? 'done' : i === index ? 'current' : 'ahead'
          return (
            <Segment
              // A new state is a new bar, so nothing rewinds on the way back.
              key={`${i}-${state}`}
              state={state}
              holdMs={state === 'current' ? holdMs : null}
              running={running}
              onDone={onAdvance}
            />
          )
        })}
      </div>

      <div className="mt-1.5 flex h-11 items-center">
        <div className={`flex min-w-0 flex-1 items-center gap-2.5 ${started ? '' : 'invisible'}`}>
          <WrapAvatar user={data.user} size="24px" />
          <span className="truncate text-[13px] font-semibold leading-5 text-ui-ink">
            @{data.user.username}
          </span>
        </div>
        {hint && <span className="mr-2 text-[13px] leading-5 text-ui-ink-2">{hint}</span>}
        {started && (
          <>
            {index > 0 && (
              <ChromeButton label="Previous" onClick={onBack} className={DESKTOP_ONLY}>
                <IconBack />
              </ChromeButton>
            )}
            {index < count - 1 && (
              <ChromeButton label="Next" onClick={onForward} className={DESKTOP_ONLY}>
                <IconForward />
              </ChromeButton>
            )}
            {holdMs !== null && (
              <ChromeButton label={paused ? 'Resume' : 'Pause'} onClick={onTogglePause}>
                {paused ? <IconPlay /> : <IconPause />}
              </ChromeButton>
            )}
          </>
        )}
        <ChromeButton
          label="Mute music"
          pressed={muted}
          onClick={onToggleMuted}
          className="-mr-3"
        >
          {muted ? <IconSoundOff /> : <IconSoundOn />}
        </ChromeButton>
      </div>
    </header>
  )
}
