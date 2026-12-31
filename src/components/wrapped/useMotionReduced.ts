'use client'

import { useSyncExternalStore } from 'react'
import { welcomeMotionReduced } from '@/components/welcome/welcomeMotion'

function subscribe(onChange: () => void) {
  const query = window.matchMedia('(prefers-reduced-motion: reduce)')
  const observer = new MutationObserver(onChange)
  query.addEventListener('change', onChange)
  observer.observe(document.documentElement, { attributeFilter: ['data-motion'] })
  return () => {
    query.removeEventListener('change', onChange)
    observer.disconnect()
  }
}

/** The OS setting or Cribble's own switch, live. */
export const useMotionReduced = () =>
  useSyncExternalStore(subscribe, welcomeMotionReduced, () => false)
