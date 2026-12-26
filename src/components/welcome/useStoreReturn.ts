'use client'

// "Zero manual refresh": coming back from the store reloads the page once,
// because a content script can't reach a tab that was already open when its
// extension was installed. shouldReconnect() decides; this only watches the
// tab and shows the beat before the reload.
import { useCallback, useEffect, useRef, useState } from 'react'
import { shouldReconnect } from '@/components/welcome/extensionPhase'
import type { ExtensionProgressSnapshot } from '@/components/welcome/welcomeProgress'

/** RECONNECTING is shown for this beat before the reload, long enough to
 *  read as a state change instead of a flicker. */
const RECONNECT_BEAT_MS = 350

export function useStoreReturn(input: {
  enabled: boolean
  detected: boolean
  progress: ExtensionProgressSnapshot
  /** Persists progress, then reloads. */
  onReconnect: () => void
}): { reconnecting: boolean; reconnect: () => void } {
  const { enabled, detected, progress, onReconnect } = input
  const { storeOpenedAt, autoReconnects } = progress
  const leftAtRef = useRef<number | null>(null)
  const timerRef = useRef<number | null>(null)
  const [reconnecting, setReconnecting] = useState(false)

  // The timer ref is the double-fire guard: visibilitychange and focus both
  // land on a tab switch, and the manual Reconnect link shares this path.
  const reconnect = useCallback(() => {
    if (timerRef.current !== null) return
    setReconnecting(true)
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      onReconnect()
    }, RECONNECT_BEAT_MS)
  }, [onReconnect])

  // Always on, so the timestamp is there even when the store click and the
  // tab switch land in the same frame. Blur covers a store opened in its
  // own window, where this tab never goes hidden.
  useEffect(() => {
    const left = () => {
      leftAtRef.current ??= Date.now()
    }
    const hidden = () => {
      if (document.visibilityState === 'hidden') left()
    }
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('blur', left)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('blur', left)
    }
  }, [])

  useEffect(() => {
    const back = () => {
      if (document.visibilityState === 'hidden') return
      const leftAt = leftAtRef.current
      // One return, one decision: focus firing after visibilitychange must
      // not evaluate the same absence twice.
      leftAtRef.current = null
      if (
        enabled &&
        shouldReconnect({ detected, storeOpenedAt, autoReconnects, leftAt, now: Date.now() })
      ) {
        reconnect()
      }
    }
    document.addEventListener('visibilitychange', back)
    window.addEventListener('focus', back)
    return () => {
      document.removeEventListener('visibilitychange', back)
      window.removeEventListener('focus', back)
    }
  }, [enabled, detected, storeOpenedAt, autoReconnects, reconnect])

  // Detection landing during the beat makes the reload pointless.
  useEffect(() => {
    if (!detected || timerRef.current === null) return
    window.clearTimeout(timerRef.current)
    timerRef.current = null
    setReconnecting(false)
  }, [detected])

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      timerRef.current = null
    },
    []
  )

  return { reconnecting, reconnect }
}
