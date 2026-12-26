'use client'

// The payoff: the rank rolls up digit by digit and the marker climbs to its
// place on the board. Every number here is the server's.
//
// Moves are transform and opacity only. React renders the final frame, so
// reduced motion simply never leaves it.
import { useRef } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { Button, StatusLine } from '@/components/ui/controls'
import { BeatFoot } from '@/components/welcome/BeatFoot'
import { boardPosition, type VerifiedSignal } from '@/components/welcome/signalState'
import {
  CRIBBLE_EASE,
  CRIBBLE_SPRING,
  welcomeMotionReduced
} from '@/components/welcome/welcomeMotion'

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']

export function RankReveal({
  signal,
  domain,
  primary,
  secondary
}: {
  signal: VerifiedSignal
  /** Where the extension said the first signal came from, if it did. */
  domain: string | null
  primary: { label: string; onClick: () => void }
  secondary: { label: string; onClick: () => void }
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const rank = signal.standing?.rank ?? null
  const totalPlayers = signal.standing?.totalPlayers ?? null
  const position = boardPosition(signal.standing)
  const points = signal.points.toLocaleString('en-US')

  // Keyed on the rank: a standing that arrives a beat late still gets its roll.
  useGSAP(
    () => {
      if (welcomeMotionReduced()) return
      const tl = gsap.timeline({ defaults: { ease: CRIBBLE_EASE } })
      // y is pinned because GSAP reads React's percentage as pixels.
      tl.fromTo(
        '.reveal-reel',
        { y: 0, yPercent: 0 },
        {
          y: 0,
          yPercent: (_: number, reel: HTMLElement) => Number(reel.dataset.digit) * -10,
          duration: 1.05,
          stagger: { each: 0.09, from: 'end' }
        },
        0
      )
      tl.from('.reveal-climb', { xPercent: -100, duration: 0.9 }, 0.3)
      tl.from('.reveal-dot', { scale: 0, duration: 0.45, ease: CRIBBLE_SPRING }, 1)
    },
    { scope: rootRef, dependencies: [rank], revertOnUpdate: true }
  )

  return (
    <div ref={rootRef}>
      <div className="flex flex-col justify-center p-5 sm:min-h-[248px] sm:p-6">
        <p className="sr-only">
          {rank === null
            ? `${points} points counted`
            : `You are ranked number ${rank}${totalPlayers === null ? '' : ` of ${totalPlayers} ranked players`}`}
        </p>
        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-2" aria-hidden>
          <span className="flex text-[80px] font-semibold tabular-nums leading-none tracking-[-0.05em] text-ui-ink sm:text-[112px]">
            {rank === null ? '+' : '#'}
            <Reels value={rank ?? signal.points} />
          </span>
          <span className="ui-body">
            {rank === null
              ? 'points. Your rank follows on the leaderboard.'
              : totalPlayers === null
              ? 'on this season’s leaderboard'
              : `of ${totalPlayers.toLocaleString('en-US')} ranked players this season`}
          </span>
        </div>

        {position !== null && totalPlayers !== null && (
          <div className="mt-6" aria-hidden>
            {/* The climb is a full-width layer slid in from the left, so the
                fill and the dot travel together on one transform. */}
            <div className="relative h-3">
              <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-ui-raised" />
              <div
                className="absolute left-0 top-0 h-full"
                style={{ width: `max(12px, ${position * 100}%)` }}
              >
                <div className="h-full overflow-hidden rounded-full">
                  <div className="reveal-climb flex h-full items-center">
                    <div className="h-1 w-full rounded-full bg-ui-accent" />
                  </div>
                </div>
                <span className="reveal-dot absolute right-0 top-0 h-3 w-3 rounded-full bg-ui-accent" />
              </div>
            </div>
            <div className="ui-small mt-1.5 flex justify-between tabular-nums">
              <span>#{totalPlayers.toLocaleString('en-US')}</span>
              <span>#1</span>
            </div>
          </div>
        )}
      </div>

      <div className="border-t border-ui-line">
        <BeatFoot
          status={
            <StatusLine
              kind="done"
              title={`${points} ${signal.points === 1 ? 'point' : 'points'}`}
              note={domain ? `Your first signal came from ${domain}.` : 'From your first signal.'}
            />
          }
        >
          <Button onClick={secondary.onClick}>{secondary.label}</Button>
          <Button variant="primary" onClick={primary.onClick}>
            {primary.label}
          </Button>
        </BeatFoot>
      </div>
    </div>
  )
}

/** One 0-9 strip per digit, parked on its digit by translateY. */
function Reels({ value }: { value: number }) {
  return (
    <>
      {String(value)
        .split('')
        .map((digit, i) => (
          <span key={i} className="inline-block h-[1em] overflow-hidden">
            <span
              data-digit={digit}
              className="reveal-reel block"
              style={{ transform: `translateY(-${Number(digit) * 10}%)` }}
            >
              {DIGITS.map((d) => (
                <span key={d} className="block h-[1em] leading-none">
                  {d}
                </span>
              ))}
            </span>
          </span>
        ))}
    </>
  )
}
