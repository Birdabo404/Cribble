// The extension stage's phase machine, kept pure so its edges can be
// pinned in vitest without a browser. The stage advances on what the
// extension reports through the handshake and on what the server has
// stored, never on the user claiming a step — the one exception is PIN,
// which nothing can observe, so it is the one acknowledged phase.
import type { ExtensionIdentity } from '@/lib/extensionBridge'

export type ExtensionPhase = 'install' | 'link' | 'pin' | 'signal' | 'reveal'

export const EXTENSION_PHASES: readonly { id: ExtensionPhase; label: string }[] = [
  { id: 'install', label: 'Install' },
  { id: 'link', label: 'Link' },
  { id: 'pin', label: 'Pin' },
  { id: 'signal', label: 'First signal' },
  { id: 'reveal', label: 'Rank' }
]

export function phaseIndex(phase: ExtensionPhase): number {
  return EXTENSION_PHASES.findIndex((p) => p.id === phase)
}

// Linked means the extension is bound to this account and can actually
// sync: registered, holding a sync token (a registered device without
// one has its uploads rejected), and bound to the signed-in user rather
// than whoever used this browser profile before. A null userId means the
// onboarding status hasn't landed, which is not evidence of a link.
export function isLinked(
  identity: ExtensionIdentity | null,
  userId: number | null
): boolean {
  if (identity === null || userId === null) return false
  return (
    identity.isRegistered &&
    identity.hasSyncToken &&
    identity.userId === userId
  )
}

export interface ExtensionPhaseInput {
  detected: boolean
  identity: ExtensionIdentity | null
  userId: number | null
  pinAcknowledged: boolean
  /** The server has tracked score for this account (lib/firstSignal.ts).
   *  The extension's own points push never sets this. */
  signalVerified: boolean
  /** The reveal has been on screen in this mount. */
  revealed: boolean
}

// INSTALL until the handshake answers, LINK until that answer says the
// device is bound to this account, PIN until the user moves past it,
// FIRST SIGNAL until the server has something to rank, then the REVEAL.
// A missing identity puts the stage back on INSTALL whatever was
// acknowledged, because an extension that is gone counts nothing. The
// reveal alone is held once shown: the rank on it is stored, and one
// missed handshake must not pull it off the screen.
export function deriveExtensionPhase(input: ExtensionPhaseInput): ExtensionPhase {
  if (input.revealed) return 'reveal'
  if (!input.detected) return 'install'
  if (!isLinked(input.identity, input.userId)) return 'link'
  if (!input.pinAcknowledged) return 'pin'
  return input.signalVerified ? 'reveal' : 'signal'
}

/** Away time (tab left → back) before a return counts as "back from the
 *  store". Flicking to the listing and back stays under it; no install
 *  with a permission dialog does. */
export const STORE_RETURN_MS = 3_500

/** Reloads the stage may trigger by itself per sitting. Each one needs its
 *  own absence, so a broken install can't spin the tab. */
export const MAX_AUTO_RECONNECTS = 3

export interface StoreReturnInput {
  detected: boolean
  storeOpenedAt: number | null
  autoReconnects: number
  /** When the tab was last left; null if it hasn't been since. */
  leftAt: number | null
  now: number
}

// A content script can't reach a tab that was open before the extension
// was installed, so coming back from the store with nothing detected is
// worth one reload.
export function shouldReconnect(input: StoreReturnInput): boolean {
  return (
    !input.detected &&
    input.storeOpenedAt !== null &&
    input.autoReconnects < MAX_AUTO_RECONNECTS &&
    input.leftAt !== null &&
    input.now - input.leftAt >= STORE_RETURN_MS
  )
}
