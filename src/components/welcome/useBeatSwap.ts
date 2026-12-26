'use client'

import { useCallback, useRef, useState, type RefObject } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { CRIBBLE_EASE, welcomeMotionReduced } from '@/components/welcome/welcomeMotion'

/** The swap between the beats of a setup stage: the old one steps left and
 *  out, the new one follows it in from the right. Returns the beat on
 *  screen, which trails `beat` by one leave. Everything marked `.beat-swap`
 *  moves; a `.beat-picture` stays put when `samePicture` says both beats
 *  share it. */
export function useBeatSwap<Beat extends string>(
  rootRef: RefObject<HTMLElement | null>,
  beat: Beat,
  samePicture?: (from: Beat, to: Beat) => boolean
): Beat {
  const [shown, setShown] = useState<Beat>(beat)
  const lastShownRef = useRef<Beat | null>(null)

  const targets = useCallback(
    (from: Beat, to: Beat) =>
      gsap.utils.toArray<HTMLElement>(
        samePicture?.(from, to) ? '.beat-swap' : '.beat-swap, .beat-picture',
        rootRef.current
      ),
    [rootRef, samePicture]
  )

  useGSAP(
    () => {
      if (shown === beat) return
      if (welcomeMotionReduced()) {
        setShown(beat)
        return
      }
      gsap.to(targets(shown, beat), {
        autoAlpha: 0,
        x: -12,
        duration: 0.16,
        ease: 'power2.out',
        overwrite: true,
        onComplete: () => setShown(beat)
      })
    },
    { scope: rootRef, dependencies: [beat, shown], revertOnUpdate: true }
  )

  useGSAP(
    () => {
      // The first mount is the page's stage entrance; only later swaps enter
      // here. Comparing against the last value (not a mounted flag) keeps
      // StrictMode's remount from doubling it.
      const last = lastShownRef.current
      lastShownRef.current = shown
      if (last === null || last === shown || welcomeMotionReduced()) return
      gsap.fromTo(
        targets(last, shown),
        { autoAlpha: 0, x: 20 },
        {
          autoAlpha: 1,
          x: 0,
          duration: 0.42,
          stagger: 0.03,
          ease: CRIBBLE_EASE,
          clearProps: 'transform,opacity,visibility'
        }
      )
    },
    { scope: rootRef, dependencies: [shown] }
  )

  return shown
}
