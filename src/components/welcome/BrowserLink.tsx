'use client'

// The picture of INSTALL and LINK: this browser on the left, Cribble on the
// right, and the line between them. Dashed until the extension is here, with
// a slow pulse now and then reaching for the empty slot; a dot running along
// it while the device registers, solid once it is linked.
import { useRef } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { BrandIcon } from '@/components/brand/BrandIcon'
import type { BrandId } from '@/components/brand/brandMarks'
import { LiquidMark } from '@/components/brand/LiquidMark'
import { IconAlert, IconCheck } from '@/components/welcome/icons'
import {
  CRIBBLE_EASE,
  CRIBBLE_SPRING,
  parkOnHidden,
  welcomeMotionReduced
} from '@/components/welcome/welcomeMotion'

/** `unverified`: the extension answered, but this page never learned who is
 *  signed in, so it can't say the device is linked. */
export type BrowserLinkState = 'idle' | 'linking' | 'linked' | 'failed' | 'unverified'

const PASS_S = 0.5
/** The dot's trip there and back. LINKED waits it out, so a registration
 *  that takes 80ms still reads as something that happened. */
export const LINK_ROUND_TRIP_MS = PASS_S * 2 * 1_000

/** The waiting mark's opacity, at rest (its `opacity-40`) and lifted. */
const MARK_REST = 0.4
const MARK_LIFTED = 0.65
const PULSE_S = 1.5
/** When the pulse's leading edge touches the slot, which then answers. */
const ARRIVAL_S = 0.94

const DESCRIPTION: Record<BrowserLinkState, string> = {
  idle: 'The extension is not in this browser yet',
  linking: 'This browser is linking to Cribble',
  linked: 'This browser is linked to Cribble',
  failed: 'This browser is not linked to Cribble',
  unverified: 'The link to Cribble is not confirmed'
}

export function BrowserLink({ browser, state }: { browser: BrandId; state: BrowserLinkState }) {
  const rootRef = useRef<HTMLDivElement>(null)
  const installed = state !== 'idle'
  const troubled = state === 'failed' || state === 'unverified'

  useGSAP(
    () => {
      if (welcomeMotionReduced()) return
      if (state === 'idle') {
        // The pulse is a soft-edged window sliding over accent dashes that
        // counter-slide by the same amount, so they stay registered with the
        // grey ones and light up in place. xPercent 0 is its leading edge at
        // the slot; at either end of the run nothing is lit.
        const travel = { duration: PULSE_S, ease: 'sine.inOut' }
        const lift = { duration: 0.5, ease: CRIBBLE_EASE }
        const settle = { duration: 0.9, ease: 'sine.inOut' }
        const breath = gsap
          .timeline({ repeat: -1, repeatDelay: 0.6, delay: 0.6 })
          .fromTo('.link-pulse', { xPercent: -100, autoAlpha: 1 }, { xPercent: 45, ...travel }, 0)
          .fromTo('.link-pulse-dashes', { xPercent: 100 }, { xPercent: -45, ...travel }, 0)
          .to('.link-slot-ring', { opacity: 0.4, ...lift }, ARRIVAL_S)
          .to('.link-mark', { opacity: MARK_LIFTED, scale: 1.04, ...lift }, ARRIVAL_S)
          .to('.link-slot-ring', { opacity: 0, ...settle })
          .to('.link-mark', { opacity: MARK_REST, scale: 1, ...settle }, '<')
        return parkOnHidden(breath)
      }
      if (state === 'linking') {
        gsap.from('.link-cribble', { scale: 0.92, duration: 0.5, ease: CRIBBLE_SPRING })
        const run = gsap.fromTo(
          '.link-runner',
          { xPercent: 0, autoAlpha: 1 },
          { xPercent: 100, duration: PASS_S, ease: 'power2.inOut', yoyo: true, repeat: -1 }
        )
        return parkOnHidden(run)
      }
      if (state === 'linked') {
        gsap.from('.link-line', { scaleX: 0, duration: 0.35, ease: CRIBBLE_EASE })
        gsap.from('.link-badge', { scale: 0.4, autoAlpha: 0, duration: 0.45, delay: 0.15, ease: CRIBBLE_SPRING })
      }
    },
    { scope: rootRef, dependencies: [state], revertOnUpdate: true }
  )

  return (
    <div
      ref={rootRef}
      role="img"
      aria-label={DESCRIPTION[state]}
      className="flex h-full items-center justify-center px-6"
    >
      <span className="flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-2xl border border-ui-line bg-ui-raised">
        <BrandIcon id={browser} size={36} />
      </span>

      <span className="relative mx-3 flex h-8 w-[clamp(72px,22vw,208px)] items-center">
        {state === 'linked' ? (
          <span className="link-line h-0.5 w-full origin-left bg-ui-accent" />
        ) : (
          <span className="w-full border-t border-dashed border-ui-line-strong" />
        )}
        {state === 'idle' && (
          <span className="link-pulse invisible absolute inset-0 overflow-hidden [mask-image:linear-gradient(to_right,transparent_55%,black_94%,transparent)]">
            <span className="link-pulse-dashes flex h-full items-center">
              <span className="w-full border-t border-dashed border-ui-accent" />
            </span>
          </span>
        )}
        {state === 'linking' && (
          // A full-width layer moved by its own width, so the dot runs end to
          // end at any size.
          <span className="link-runner invisible absolute inset-x-1 top-1/2 h-0">
            <span className="absolute -left-1 -top-1 h-2 w-2 rounded-full bg-ui-accent" />
          </span>
        )}
        {(state === 'linked' || troubled) && (
          <span className="absolute inset-0 flex items-center justify-center">
            <span
              className={`link-badge flex h-7 w-7 items-center justify-center rounded-full ${
                troubled ? 'bg-ui-surface text-ui-accent-text' : 'bg-ui-accent text-ui-on-accent'
              }`}
            >
              {troubled ? <IconAlert size={20} /> : <IconCheck size={16} />}
            </span>
          </span>
        )}
      </span>

      <span
        className={`link-cribble relative flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-2xl border ${
          installed ? 'border-ui-line bg-ui-raised' : 'border-dashed border-ui-line-strong'
        }`}
      >
        {state === 'idle' && (
          // Over the tile's own border, dash for dash.
          <span className="link-slot-ring absolute -inset-px rounded-2xl border border-dashed border-ui-accent opacity-0" />
        )}
        <LiquidMark size={38} still className={installed ? '' : 'link-mark opacity-40 grayscale'} />
      </span>
    </div>
  )
}
