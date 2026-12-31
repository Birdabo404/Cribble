'use client'

// The card assembles itself once, on arrival: tiles pop in, then their insides
// follow. Changing theme or size afterwards is instant.

import type { RefObject } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import {
  CRIBBLE_EASE,
  CRIBBLE_SPRING,
  welcomeMotionReduced
} from '@/components/welcome/welcomeMotion'

const NUMBER = /^[\d,]+(\.\d+)?/

/** "1.24B" at half way is "0.62B": same decimals, same grouping, same unit. */
export function countedText(value: string, progress: number): string {
  const match = NUMBER.exec(value)
  if (!match || progress >= 1) return value
  const decimals = match[1] ? match[1].length - 1 : 0
  const target = Number(match[0].replace(/,/g, ''))
  const now = (target * progress).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    useGrouping: match[0].includes(',')
  })
  return now + value.slice(match[0].length)
}

export function useCardBuildIn(rootRef: RefObject<HTMLElement | null>) {
  useGSAP(
    () => {
      // Under reduced motion the scene's own short fade is all there is.
      if (welcomeMotionReduced()) return
      const all = (name: string) => gsap.utils.toArray<HTMLElement>(name, rootRef.current)
      const tl = gsap.timeline({ defaults: { ease: CRIBBLE_EASE } })

      tl.fromTo(
        all('.card-tile'),
        { opacity: 0, scale: 0.92 },
        { opacity: 1, scale: 1, duration: 0.5, ease: CRIBBLE_SPRING, stagger: 0.055 },
        0.15
      )
        .fromTo(all('.card-bar'), { scaleY: 0 }, { scaleY: 1, duration: 0.6, stagger: 0.04 }, 0.4)
        .fromTo(all('.card-split'), { scaleX: 0 }, { scaleX: 1, duration: 0.7 }, 0.6)
        .fromTo(
          all('.card-pixel'),
          { opacity: 0 },
          { opacity: 1, duration: 0.2, ease: 'none', stagger: { amount: 0.8 } },
          0.6
        )

      for (const el of all('.card-count')) {
        const value = el.dataset.value ?? ''
        if (!NUMBER.test(value)) continue
        // Only the text changes. Each number sits alone at the end of its
        // tile, so nothing around it moves.
        const state = { progress: 0 }
        tl.to(
          state,
          {
            progress: 1,
            duration: 0.9,
            onUpdate: () => {
              el.textContent = countedText(value, state.progress)
            }
          },
          0.3
        )
      }
    },
    { scope: rootRef }
  )
}
