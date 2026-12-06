'use client'

import { useCallback, useSyncExternalStore } from 'react'

export const CRT_HIDDEN_KEY = 'cribble:crt-hidden'

/** Raw localStorage value → hidden flag; only `'1'` hides the CRT. */
export function parseCrtHidden(raw: string | null | undefined): boolean {
  return raw === '1'
}

type Listener = () => void

const listeners = new Set<Listener>()
// In-memory fallback used only when localStorage throws (e.g. blocked storage).
let memoryFallback: boolean | null = null
let storageBound = false

function notify(): void {
  listeners.forEach((listener) => listener())
}

function handleStorage(event: StorageEvent): void {
  if (event.key !== null && event.key !== CRT_HIDDEN_KEY) return
  memoryFallback = null
  notify()
}

function bindStorage(): void {
  if (storageBound || typeof window === 'undefined') return
  window.addEventListener('storage', handleStorage)
  storageBound = true
}

function unbindStorage(): void {
  if (!storageBound || typeof window === 'undefined') return
  window.removeEventListener('storage', handleStorage)
  storageBound = false
}

export function readCrtHidden(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return parseCrtHidden(window.localStorage.getItem(CRT_HIDDEN_KEY))
  } catch {
    return memoryFallback ?? false
  }
}

export function writeCrtHidden(hidden: boolean): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(CRT_HIDDEN_KEY, hidden ? '1' : '0')
    memoryFallback = null
  } catch {
    memoryFallback = hidden
  }
  notify()
}

export function subscribeCrtHidden(listener: Listener): () => void {
  listeners.add(listener)
  bindStorage()
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) unbindStorage()
  }
}

/** SSR snapshot: null keeps the CRT unmounted until the client reads
 *  localStorage, avoiding both hydration mismatches and a flash of the TV
 *  before hiding. */
export function getCrtHiddenServerSnapshot(): boolean | null {
  return null
}

export function getCrtHiddenClientSnapshot(): boolean {
  return readCrtHidden()
}

/** Test-only helper to clear fallback state between isolated unit tests. */
export function resetCrtHiddenForTest(): void {
  memoryFallback = null
}

export interface CrtHiddenState {
  /** True when the user has hidden the leaderboard TV. */
  hidden: boolean
  /** True only on the client once localStorage confirms the TV is visible. */
  showCrt: boolean
  setHidden: (next: boolean) => void
  toggle: () => void
}

export function useCrtHidden(): CrtHiddenState {
  const snapshot = useSyncExternalStore(
    subscribeCrtHidden,
    getCrtHiddenClientSnapshot,
    getCrtHiddenServerSnapshot
  )

  const setHidden = useCallback((next: boolean) => {
    writeCrtHidden(next)
  }, [])

  const toggle = useCallback(() => {
    writeCrtHidden(!readCrtHidden())
  }, [])

  return {
    hidden: snapshot === true,
    showCrt: snapshot === false,
    setHidden,
    toggle
  }
}
