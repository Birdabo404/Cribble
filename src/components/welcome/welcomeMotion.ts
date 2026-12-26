// GSAP glue for the welcome flow. Every welcome component that animates
// imports from here, so the module's side effect registers the plugins and
// the site's signature ease exactly once — client-side only, since 'use
// client' modules still evaluate during SSR.
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { CustomEase } from 'gsap/CustomEase'
import { prefersReducedMotion } from '@/lib/motion'

/** GSAP ease name mirroring the site-wide cubic-bezier(0.22, 1, 0.36, 1),
 *  so GSAP motion and the remaining CSS motion read as one system. */
export const CRIBBLE_EASE = 'cribble'

/** A stiff spring: one small overshoot, settled by 70%. For things that
 *  land (a pin, a check, a digit), never for panels or text. */
export const CRIBBLE_SPRING = 'cribble-spring'

if (typeof window !== 'undefined') {
  gsap.registerPlugin(useGSAP, CustomEase)
  CustomEase.create(CRIBBLE_EASE, '0.22,1,0.36,1')
  CustomEase.create(
    CRIBBLE_SPRING,
    'M0,0 C0.1,0 0.18,0.72 0.3,0.98 0.38,1.13 0.48,1.07 0.58,1.015 0.7,0.985 0.84,1 1,1'
  )
}

/** True when motion should be instant states with zero loops. Honors BOTH
 *  the OS media query and Cribble's in-app Appearance kill switch
 *  (html[data-motion='reduced']). GSAP writes inline styles that the CSS
 *  kill-switch rules can't touch, so every welcome tween and loop must
 *  consult this guard itself. */
export function welcomeMotionReduced(): boolean {
  if (typeof document === 'undefined') return true
  return (
    prefersReducedMotion() ||
    document.documentElement.dataset.motion === 'reduced'
  )
}

/** Runs an endless animation under the tab-visibility contract: a hidden tab
 *  parks it (checked up front — the effect may run while already hidden), a
 *  visible one resumes it, and the returned cleanup reverts it. */
export function parkOnHidden(loop: gsap.core.Animation): () => void {
  const sync = () => {
    if (document.hidden) loop.pause()
    else loop.resume()
  }
  sync()
  document.addEventListener('visibilitychange', sync)
  return () => {
    document.removeEventListener('visibilitychange', sync)
    loop.revert()
  }
}
