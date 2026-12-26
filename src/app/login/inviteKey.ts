// Invite keys are always CRIB-XXXX-XXXX; the cells collect the 8 characters
// after the prefix. Browser-safe: lib/inviteCodes pulls in node:crypto.
export const KEY_LENGTH = 8
export const KEY_PREFIX = 'CRIB'

/** Uppercase, and only characters that can appear in a key. */
export function cleanKeyChars(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '')
}

/** Text for the cells: drops the prefix when it looks like a full key, so
 *  pasting "CRIB-ABCD-EFGH" fills them exactly. */
export function keyPayload(raw: string): string {
  const cleaned = cleanKeyChars(raw)
  const isFullKey =
    cleaned.startsWith(KEY_PREFIX) && cleaned.length >= KEY_PREFIX.length + KEY_LENGTH
  return (isFullKey ? cleaned.slice(KEY_PREFIX.length) : cleaned).slice(0, KEY_LENGTH)
}

/** The full key, or null until every character is there. */
export function formatKey(payload: string): string | null {
  if (payload.length !== KEY_LENGTH) return null
  return `${KEY_PREFIX}-${payload.slice(0, 4)}-${payload.slice(4)}`
}
