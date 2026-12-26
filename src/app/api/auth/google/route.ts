import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { resolveAppUrl, resolveGoogleRedirectUri } from '@/lib/appUrl'
import { googleConfig, GOOGLE_STATE_COOKIE, GOOGLE_VERIFIER_COOKIE } from '@/lib/auth/google'
import { normalizeInviteCode } from '@/lib/inviteCodes'
import { checkRateLimit, rateLimitConfigs } from '@/lib/rateLimit'
import { stashSignupIntent } from '@/lib/signupIntent'

export const dynamic = 'force-dynamic'

// Google OAuth 2.0 with PKCE, the same shape as the X flow. This and the
// callback use the api rate limit, not the auth one: that allows an address
// five tries in fifteen minutes, and a whole campus can share one.
export async function GET(request: NextRequest) {
  const appUrl = resolveAppUrl(request)

  // OAuth flows are browser navigations, so a rate-limited attempt lands
  // back on /login with a visible error rather than a raw 429 body.
  const rateLimitResult = checkRateLimit(request, rateLimitConfigs.api)
  if (!rateLimitResult.success) {
    return NextResponse.redirect(`${appUrl}/login?error=google_rate_limited`)
  }

  const config = googleConfig()
  if (!config) {
    return NextResponse.redirect(`${appUrl}/login?error=google_not_configured`)
  }

  const state = crypto.randomUUID()
  const codeVerifier = crypto.randomBytes(32).toString('base64url')
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url')
  const inviteCode = request.nextUrl.searchParams.get('invite')

  const authUrl = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    response_type: 'code',
    client_id: config.clientId,
    redirect_uri: resolveGoogleRedirectUri(request, appUrl),
    scope: 'openid email profile',
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    // Without this Google skips straight back with whichever account is
    // signed in, and a student may want the school one or their own.
    prompt: 'select_account'
  }).toString()

  const cookie = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 600
  } as const
  const response = NextResponse.redirect(authUrl)
  response.cookies.set(GOOGLE_STATE_COOKIE, state, cookie)
  response.cookies.set(GOOGLE_VERIFIER_COOKIE, codeVerifier, cookie)
  // Only redeemed once the account is created.
  if (inviteCode) {
    response.cookies.set('cribble_invite', normalizeInviteCode(inviteCode), cookie)
  } else {
    response.cookies.delete('cribble_invite')
  }
  stashSignupIntent(request, response)
  return response
}
