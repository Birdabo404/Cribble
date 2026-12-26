'use client'

// The live half of FIRST SIGNAL. Two sources, two roles: the extension's
// CRIBBLE_POINTS_EARNED push says something was just recorded, which makes
// this ask it to sync now and poll faster; only the onboarding endpoint
// reading stored score finishes the mission.
import { useEffect, useState } from 'react'
import { forceExtensionSync, subscribeExtensionMessages } from '@/lib/extensionBridge'
import {
  parsePointsPush,
  parseVerifiedSignal,
  signalPollMs,
  type SignalCatch,
  type VerifiedSignal
} from '@/components/welcome/signalState'

const STATUS_URL = '/api/user/onboarding?standing=1'
const LANDED_TITLE = 'You’re on the board · Cribble'

/** The board is read right after the score, so a missing rank means that
 *  one read failed. Worth a few more tries before showing points alone. */
const STANDING_RETRY_MS = 1_500
const STANDING_RETRIES = 3

async function readVerified(signal: AbortSignal): Promise<VerifiedSignal | null> {
  try {
    const res = await fetch(STATUS_URL, { credentials: 'include', cache: 'no-store', signal })
    return res.ok ? parseVerifiedSignal(await res.json()) : null
  } catch {
    return null
  }
}

export interface FirstSignal {
  caught: SignalCatch | null
  verified: VerifiedSignal | null
}

export function useFirstSignal(input: {
  /** Linked, and not a returning user on their way through. */
  active: boolean
  /** Events the extension is holding, from the last handshake. */
  queued: number
}): FirstSignal {
  const { active, queued } = input
  const [caught, setCaught] = useState<SignalCatch | null>(null)
  const [verified, setVerified] = useState<VerifiedSignal | null>(null)
  const isCaught = caught !== null
  const isVerified = verified !== null

  useEffect(() => {
    if (!active) return
    return subscribeExtensionMessages((msg) => {
      const push = parsePointsPush(msg)
      if (push) setCaught((current) => (current?.domain ? current : push))
    })
  }, [active])

  // A push can miss a sleeping tab; an event still in the queue can't.
  useEffect(() => {
    if (active && queued > 0) setCaught((current) => current ?? { points: null, domain: null })
  }, [active, queued])

  useEffect(() => {
    if (!active || isVerified) return
    const controller = new AbortController()
    const { signal } = controller
    const pageTitle = document.title
    let timer: number | undefined
    let busy = false
    // A read already under way may predate the sync that asked for this one.
    let askedAgain = false

    const poll = async () => {
      window.clearTimeout(timer)
      if (busy) {
        askedAgain = true
        return
      }
      busy = true
      const found = await readVerified(signal)
      busy = false
      if (signal.aborted) return
      if (!found) {
        timer = window.setTimeout(() => void poll(), askedAgain ? 0 : signalPollMs(isCaught))
        askedAgain = false
        return
      }
      if (document.visibilityState === 'visible') {
        setVerified(found)
        return
      }
      // It landed while the user is still over in the AI tool. Say so on the
      // tab and hold the reveal; the read on return shows the live numbers.
      document.title = LANDED_TITLE
    }

    const onVisible = () => {
      if (document.visibilityState === 'visible') void poll()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)

    if (isCaught) {
      void forceExtensionSync().then(() => {
        if (!signal.aborted) void poll()
      })
    }
    void poll()

    return () => {
      controller.abort()
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
      if (document.title === LANDED_TITLE) document.title = pageTitle
    }
  }, [active, isCaught, isVerified])

  const needsStanding = isVerified && verified.standing === null
  useEffect(() => {
    if (!needsStanding) return
    const controller = new AbortController()
    let left = STANDING_RETRIES
    let timer: number | undefined
    const retry = () => {
      if (left-- <= 0) return
      timer = window.setTimeout(async () => {
        const found = await readVerified(controller.signal)
        if (controller.signal.aborted) return
        if (found?.standing) setVerified(found)
        else retry()
      }, STANDING_RETRY_MS)
    }
    retry()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [needsStanding])

  return { caught, verified }
}
