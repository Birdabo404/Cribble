'use client'

// Photographs the off-screen card. Each theme and size is taken once and the
// same PNG serves every action.

import { useCallback, useEffect, useRef, type RefObject } from 'react'
import { captureElementToBlob } from '@/components/leaderboard/share/capture'

const SETTLE_LIMIT_MS = 5_000

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

const settled = (image: HTMLImageElement) =>
  image.complete
    ? Promise.resolve()
    : new Promise<void>((resolve) => {
        image.addEventListener('load', () => resolve(), { once: true })
        image.addEventListener('error', () => resolve(), { once: true })
      })

async function photograph(card: HTMLElement): Promise<Blob> {
  const loading = [document.fonts.ready, ...[...card.querySelectorAll('img')].map(settled)]
  await Promise.race([Promise.all(loading), pause(SETTLE_LIMIT_MS)])
  // A failed avatar has only just asked React for its monogram.
  await pause(50)
  // The card is laid out at its export size, so one card pixel is one pixel.
  return captureElementToBlob(card, { pixelRatio: 1, type: 'image/png' })
}

export interface CardImage {
  /** The PNG if it is already taken, for work that cannot wait. */
  ready: () => Blob | null
  get: () => Promise<Blob>
}

/** `look` names what the card currently shows. */
export function useCardImage(
  cardRef: RefObject<HTMLElement | null>,
  look: string,
  prepareAfterMs: number
): CardImage {
  const takenRef = useRef(new Map<string, Blob>())
  const pendingRef = useRef(new Map<string, Promise<Blob>>())
  const lookRef = useRef(look)
  lookRef.current = look

  const get = useCallback(async (): Promise<Blob> => {
    const wanted = lookRef.current
    const taken = takenRef.current.get(wanted)
    if (taken) return taken

    let pending = pendingRef.current.get(wanted)
    if (!pending) {
      const card = cardRef.current
      if (!card) throw new Error('The card is not on the page')
      pending = photograph(card)
      pendingRef.current.set(wanted, pending)
    }
    try {
      const blob = await pending
      // The look changed under the camera: this picture is of neither.
      if (lookRef.current !== wanted) return await get()
      takenRef.current.set(wanted, blob)
      return blob
    } finally {
      pendingRef.current.delete(wanted)
    }
  }, [cardRef])

  useEffect(() => {
    // Ready before the first press, but after things have stopped moving.
    const timer = setTimeout(() => void get().catch(() => {}), prepareAfterMs)
    return () => clearTimeout(timer)
  }, [get, look, prepareAfterMs])

  const ready = useCallback(() => takenRef.current.get(lookRef.current) ?? null, [])
  return { ready, get }
}
