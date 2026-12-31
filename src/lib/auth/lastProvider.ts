export const LAST_PROVIDER_COOKIE = 'cribble_last_provider'

export type LastProvider = 'github' | 'google' | 'twitter'

const LAST_PROVIDER_VALUES: ReadonlySet<string> = new Set(['github', 'google', 'twitter'])

export const LAST_PROVIDER_MAX_AGE = 365 * 24 * 60 * 60

/** A stored cookie is untrusted input: only the three provider names count. */
export function parseLastProvider(value: string | null | undefined): LastProvider | null {
  return value && LAST_PROVIDER_VALUES.has(value) ? (value as LastProvider) : null
}

/** Holds only the provider name, never an account id or email, and outlives sign-out. */
export function lastProviderCookieOptions() {
  return {
    path: '/',
    maxAge: LAST_PROVIDER_MAX_AGE,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    httpOnly: false
  }
}
