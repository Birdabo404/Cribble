import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto'
import { googleConfig, type GoogleProfile } from '@/lib/auth/google'

// A new Google user picks a handle before there is an account. Until then
// what Google told us waits in this cookie: encrypted, because it holds
// their email, and authenticated, because the account is created from it.

export const PENDING_SIGNUP_COOKIE = 'cribble_google_pending'

/** Seconds. Long enough to settle on a handle. */
export const PENDING_SIGNUP_MAX_AGE = 15 * 60

const CIPHER = 'aes-256-gcm'
const IV_BYTES = 12
const TAG_BYTES = 16

function encryptionKey(): Uint8Array {
  const config = googleConfig()
  if (!config) throw new Error('Google sign-in is not configured')
  return new Uint8Array(
    hkdfSync('sha256', config.clientSecret, '', 'cribble google pending signup', 32)
  )
}

export function sealPendingSignup(profile: GoogleProfile): string {
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv(CIPHER, encryptionKey(), iv)
  const expiresAt = Date.now() + PENDING_SIGNUP_MAX_AGE * 1000
  const sealed = Buffer.concat([
    cipher.update(JSON.stringify({ profile, expiresAt }), 'utf8'),
    cipher.final()
  ])
  return Buffer.concat([iv, cipher.getAuthTag(), sealed]).toString('base64url')
}

/** The profile a cookie holds, or null when it is missing, altered or old. */
export function openPendingSignup(cookie: string | undefined): GoogleProfile | null {
  if (!cookie) return null
  try {
    const bytes = Buffer.from(cookie, 'base64url')
    const decipher = createDecipheriv(CIPHER, encryptionKey(), bytes.subarray(0, IV_BYTES), {
      authTagLength: TAG_BYTES
    })
    decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES))
    const opened = Buffer.concat([
      decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)),
      decipher.final()
    ])
    const { profile, expiresAt } = JSON.parse(opened.toString('utf8'))
    return expiresAt > Date.now() ? profile : null
  } catch {
    return null
  }
}
