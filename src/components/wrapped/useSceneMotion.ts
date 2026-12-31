'use client'

// The motion grammar of the story, in one place. Slides are plain markup and
// opt in by class:
//
//   wrap-enter  slides in a short way, in document order
//   wrap-reel   a digit strip rolls to its digit
//   wrap-grow   a bar grows from its left end
//   wrap-land   one small thing arrives last, on the spring
//
// Leaving is quick and goes the way the reader is heading. React always
// renders the final frame, so reduced motion only ever fades.

import { useState, type RefObject } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import {
  CRIBBLE_EASE,
  CRIBBLE_SPRING,
  welcomeMotionReduced
} from '@/components/welcome/welcomeMotion'

const LEAVE_S = 0.14
const TRAVEL_PX = 18

/** Returns the scene on screen, which trails `scene` by one leave. */
export function useSceneMotion<Scene extends string>(
  sceneRef: RefObject<HTMLElement | null>,
  scene: Scene,
  direction: 1 | -1
): Scene {
  const [shown, setShown] = useState(scene)

  useGSAP(
    () => {
      if (shown === scene) return
      gsap.to(sceneRef.current, {
        opacity: 0,
        x: welcomeMotionReduced() ? 0 : -TRAVEL_PX * direction * 0.6,
        duration: welcomeMotionReduced() ? 0.08 : LEAVE_S,
        ease: 'power2.out',
        overwrite: true,
        onComplete: () => setShown(scene)
      })
    },
    { dependencies: [scene, shown] }
  )

  useGSAP(
    () => {
      const root = sceneRef.current
      if (!root) return
      gsap.killTweensOf(root)
      gsap.set(root, { x: 0, opacity: 1 })
      if (welcomeMotionReduced()) {
        gsap.fromTo(root, { opacity: 0 }, { opacity: 1, duration: 0.15, ease: 'none' })
        return
      }

      const all = (name: string) => gsap.utils.toArray<HTMLElement>(name, root)
      const tl = gsap.timeline({ defaults: { ease: CRIBBLE_EASE } })
      const enter = all('.wrap-enter')
      if (enter.length > 0) {
        tl.fromTo(
          enter,
          { opacity: 0, x: TRAVEL_PX * direction },
          { opacity: 1, x: 0, duration: 0.55, stagger: 0.05, clearProps: 'transform,opacity' },
          0
        )
      }
      const reels = all('.wrap-reel')
      if (reels.length > 0) {
        // y is pinned because GSAP reads React's percentage as pixels.
        tl.fromTo(
          reels,
          { y: 0, yPercent: 0 },
          {
            y: 0,
            yPercent: (_: number, reel: HTMLElement) => Number(reel.dataset.digit) * -10,
            duration: 1.05,
            stagger: { each: 0.07, from: 'end' }
          },
          0.05
        )
      }
      const bars = all('.wrap-grow')
      if (bars.length > 0) {
        tl.fromTo(bars, { scaleX: 0 }, { scaleX: 1, duration: 0.8, stagger: 0.07 }, 0.25)
      }
      const landing = all('.wrap-land')
      if (landing.length > 0) {
        tl.fromTo(
          landing,
          { scaleY: 0.5, opacity: 0 },
          { scaleY: 1, duration: 0.5, ease: CRIBBLE_SPRING },
          0.95
        ).to(landing, { opacity: 1, duration: 0.12, ease: 'none' }, 0.95)
      }
    },
    { dependencies: [shown], revertOnUpdate: true }
  )

  return shown
}
