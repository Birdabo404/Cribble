import { z } from 'zod'
import { readVerifiedEmail, type VerifiedEmail } from '@/lib/auth/eduDomains'
import { providerFromAvatar } from '@/lib/auth/identities'
import { DISPLAY_NAME_MAX } from '@/lib/auth/signupRules'
import { cleanInlineText } from '@/lib/profileText'

export const GOOGLE_STATE_COOKIE = 'google_oauth_state'
export const GOOGLE_VERIFIER_COOKIE = 'google_code_verifier'

/** Null until both variables are set. Until then /login hides the button. */
export function googleConfig(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim()
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim()
  return clientId && clientSecret ? { clientId, clientSecret } : null
}

export interface GoogleProfile {
  /** Google's permanent id for the person. Their email can change. */
  sub: string
  name: string
  picture: string
  email: VerifiedEmail
}

const claimsSchema = z.object({
  iss: z.enum(['https://accounts.google.com', 'accounts.google.com']),
  aud: z.string(),
  exp: z.number(),
  // Capped so "google:" plus this still fits users.twitter_id, varchar(255).
  sub: z.string().min(1).max(240),
  name: z.unknown().optional(),
  picture: z.unknown().optional(),
  email: z.unknown().optional(),
  email_verified: z.unknown().optional(),
  hd: z.unknown().optional()
})

/**
 * The profile inside the ID token of a token response, or null when it isn't
 * a current token for this app.
 *
 * The signature is not checked. The token has to come straight from Google's
 * token endpoint, where TLS and our client secret stand in for it (OpenID
 * Connect Core, 3.1.3.7). Never pass in one a browser sent.
 */
export function readIdToken(idToken: unknown, clientId: string): GoogleProfile | null {
  let payload: unknown
  try {
    const [, encoded] = String(idToken).split('.')
    payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'))
  } catch {
    return null
  }
  const { success, data: claims } = claimsSchema.safeParse(payload)
  if (!success || claims.aud !== clientId || claims.exp * 1000 <= Date.now()) return null

  return {
    sub: claims.sub,
    name: cleanDisplayName(claims.name),
    picture: avatarUrl(claims.picture),
    email: readVerifiedEmail(claims)
  }
}

export function cleanDisplayName(value: unknown): string {
  // The cap can cut an emoji in two, and Postgres rejects half of one.
  return (cleanInlineText(value, DISPLAY_NAME_MAX) ?? '').replace(/[\uD800-\uDBFF]$/, '')
}

function avatarUrl(picture: unknown): string {
  if (typeof picture !== 'string' || picture.length > 1024) return ''
  if (!picture.startsWith('https://') || providerFromAvatar(picture) !== 'google') return ''
  // Google links the 96px size, and profiles show it larger.
  return picture.replace(/=s96-c$/, '=s400-c')
}
