// The first-signal beat's data: what the extension claims, what the server
// confirms, and how often to ask. Pure, so the rule that only the server
// can finish the mission is pinned in vitest.
import type { ExtensionIncomingMessage } from '@/lib/extensionBridge'

export interface SignalStanding {
  rank: number | null
  totalPlayers: number | null
}

/** The server's word: tracked score is stored for this account. */
export interface VerifiedSignal {
  points: number
  standing: SignalStanding | null
}

/** The extension's word: it recorded something. Shown while the server
 *  confirms, never treated as proof. */
export interface SignalCatch {
  points: number | null
  domain: string | null
}

function positiveInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.round(value)
    : null
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : null
}

/** `verified` off an onboarding response: true, false, or null for unknown
 *  (the read failed, or the response predates the field). */
export function parseSignalVerified(status: unknown): boolean | null {
  const verified = record(record(status)?.firstSignal)?.verified
  return typeof verified === 'boolean' ? verified : null
}

/** The verified signal in an onboarding response, or null while there is
 *  none. extensionLinked is on the same response and is not consulted: an
 *  empty registration sets it. */
export function parseVerifiedSignal(status: unknown): VerifiedSignal | null {
  if (parseSignalVerified(status) !== true) return null
  const signal = record(record(status)?.firstSignal)
  const points = positiveInt(signal?.points)
  if (points === null) return null
  const standing = record(signal?.standing)
  return {
    points,
    standing: standing && {
      rank: positiveInt(standing.rank),
      totalPlayers: positiveInt(standing.totalPlayers)
    }
  }
}

/** A usable CRIBBLE_POINTS_EARNED, or null for anything else. */
export function parsePointsPush(msg: ExtensionIncomingMessage): SignalCatch | null {
  if (msg.type !== 'CRIBBLE_POINTS_EARNED') return null
  const points = positiveInt(msg.points)
  if (points === null) return null
  const domain =
    typeof msg.domain === 'string' && msg.domain.length > 0 && msg.domain !== 'unknown'
      ? msg.domain
      : null
  return { points, domain }
}

/** Gap before the next status poll. Quick once the extension has caught
 *  something, since the sync it triggers lands within about a second. */
export function signalPollMs(caught: boolean): number {
  return caught ? 900 : 3_000
}

/** Where a rank sits on the board, 0 (last) to 1 (first). Null when either
 *  number is missing. */
export function boardPosition(standing: SignalStanding | null): number | null {
  if (!standing || standing.rank === null || standing.totalPlayers === null) return null
  const { rank, totalPlayers } = standing
  if (rank > totalPlayers) return null
  return totalPlayers === 1 ? 1 : (totalPlayers - rank) / (totalPlayers - 1)
}
