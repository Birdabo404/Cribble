import type { NextRequest, NextResponse } from 'next/server'
import type { CountMode } from '@/lib/countMode'
import { normalizeInviteCode } from '@/lib/inviteCodes'
import { isMobileUserAgent } from '@/lib/mobileUserAgent'

// The pre-signup guard. Browser tracking needs the desktop extension, so a
// phone signup that isn't tokens-only creates an account that can never
// score. The provider has to identify the user before we know whether they
// are new, so /login states what the visitor asked for, the OAuth start
// route parks it in a cookie, and the callback decides.

export const SIGNUP_INTENT_COOKIE = 'cribble_signup_intent'

/** Same lifetime as the OAuth state cookies it travels with. */
const SIGNUP_INTENT_MAX_AGE = 600

/**
 * tokens_only: create the account even on a phone, tracking agent tokens.
 * existing: sign in only. The handoff panel sends it so a device the UA
 * test misses (iPadOS reports a desktop Mac) still can't create an account.
 */
const SIGNUP_INTENTS = ['tokens_only', 'existing'] as const

export type SignupIntent = (typeof SIGNUP_INTENTS)[number]

export function parseSignupIntent(value: unknown): SignupIntent | null {
  return SIGNUP_INTENTS.find((intent) => intent === value) ?? null
}

/** OAuth start: remember the intent, or clear one left by an earlier try. */
export function stashSignupIntent(request: NextRequest, response: NextResponse): void {
  const intent = parseSignupIntent(request.nextUrl.searchParams.get('intent'))
  if (!intent) {
    response.cookies.delete(SIGNUP_INTENT_COOKIE)
    return
  }
  response.cookies.set(SIGNUP_INTENT_COOKIE, intent, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: SIGNUP_INTENT_MAX_AGE
  })
}

export type NewSignupDecision =
  | { action: 'handoff' }
  | { action: 'create'; metadata: { count_mode?: CountMode } }

/** What a callback does with an identity that has no account yet. */
export function decideNewSignup(request: NextRequest): NewSignupDecision {
  const intent = parseSignupIntent(request.cookies.get(SIGNUP_INTENT_COOKIE)?.value)
  if (intent === 'tokens_only') {
    // count_mode is what keeps the extension wall away from this account.
    return { action: 'create', metadata: { count_mode: 'tokens' } }
  }
  if (intent === 'existing' || isMobileUserAgent(request.headers.get('user-agent'))) {
    return { action: 'handoff' }
  }
  return { action: 'create', metadata: {} }
}

/** An invite safe to echo into a link: the charset and length the validate
 *  route accepts. Anything else is dropped, never rejected. */
export function linkableInvite(raw: string | null | undefined): string | null {
  const code = normalizeInviteCode(raw ?? '')
  return /^[A-Z0-9-]{4,32}$/.test(code) ? code : null
}

/** /login on `origin`, carrying the invite when there is one. */
export function loginUrl(
  origin: string,
  { invite, handoff = false }: { invite: string | null; handoff?: boolean }
): string {
  const url = new URL('/login', origin)
  if (handoff) url.searchParams.set('handoff', 'desktop')
  if (invite) url.searchParams.set('invite', invite)
  return url.toString()
}
