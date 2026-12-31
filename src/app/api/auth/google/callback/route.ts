import { revalidateTag } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { resolveAppUrl, resolveGoogleRedirectUri } from '@/lib/appUrl'
import {
  googleConfig,
  GOOGLE_STATE_COOKIE,
  GOOGLE_VERIFIER_COOKIE,
  readIdToken
} from '@/lib/auth/google'
import { accountIdFor, findAccount, recordIdentity } from '@/lib/auth/identities'
import {
  LAST_PROVIDER_COOKIE,
  lastProviderCookieOptions
} from '@/lib/auth/lastProvider'
import {
  PENDING_SIGNUP_COOKIE,
  PENDING_SIGNUP_MAX_AGE,
  sealPendingSignup
} from '@/lib/auth/pendingSignup'
import { startSession } from '@/lib/auth/session'
import { ensureHouseEntitlements } from '@/lib/houseEntitlements'
import { publicProfileCacheTag } from '@/lib/publicProfile'
import { checkRateLimit, rateLimitConfigs } from '@/lib/rateLimit'
import {
  decideNewSignup,
  linkableInvite,
  loginUrl,
  SIGNUP_INTENT_COOKIE
} from '@/lib/signupIntent'
import { createServiceClient } from '@/lib/supabaseServer'
import { runTeamIdentityTripwire } from '@/lib/teamTripwire'

export const dynamic = 'force-dynamic'

const supabase = createServiceClient()

// Google OAuth callback. Someone with an account is signed in here. Anyone
// new goes on to /signup/complete to pick a handle, and gets an account when
// they submit that (POST /api/auth/google/complete).
export async function GET(request: NextRequest) {
  const appUrl = resolveAppUrl(request)
  const fail = (error: string) => NextResponse.redirect(`${appUrl}/login?error=${error}`)

  const rateLimitResult = checkRateLimit(request, rateLimitConfigs.api)
  if (!rateLimitResult.success) return fail('google_rate_limited')

  const config = googleConfig()
  if (!config) return fail('google_not_configured')

  try {
    const { searchParams } = request.nextUrl
    const error = searchParams.get('error')
    if (error) {
      console.error('Google OAuth error:', error)
      return fail('google_oauth_denied')
    }
    const code = searchParams.get('code')
    if (!code) return fail('google_missing_code')

    const storedState = request.cookies.get(GOOGLE_STATE_COOKIE)?.value
    if (!storedState || storedState !== searchParams.get('state')) {
      return fail('google_invalid_state')
    }
    const codeVerifier = request.cookies.get(GOOGLE_VERIFIER_COOKIE)?.value
    if (!codeVerifier) return fail('google_missing_verifier')

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: resolveGoogleRedirectUri(request, appUrl),
        code_verifier: codeVerifier,
        client_id: config.clientId,
        client_secret: config.clientSecret
      })
    })
    if (!tokenRes.ok) {
      // Never log the response body: it can carry tokens or account details.
      console.error(`Google token exchange failed with status ${tokenRes.status}`)
      return fail('google_token_failed')
    }
    const profile = readIdToken((await tokenRes.json()).id_token, config.clientId)
    if (!profile) return fail('google_invalid_token')

    const lookup = await findAccount(supabase, 'google', profile.sub)

    if (lookup.status === 'found') {
      const account = lookup.user
      if (account.status === 'banned') return fail('account_banned')

      // Handle and name were chosen here, so only the photo follows Google,
      // and only for an account that got its photo from Google to begin with.
      const ownsPhoto = account.twitter_id === accountIdFor('google', profile.sub)
      const photo = (ownsPhoto && profile.picture) || account.twitter_profile_image
      const { error: updateError } = await supabase
        .from('users')
        .update({ twitter_profile_image: photo, last_login: new Date().toISOString() })
        .eq('id', account.id)
      if (updateError) {
        console.error('Failed to update Google user:', updateError)
        return fail('google_user_update_failed')
      }
      if (photo !== account.twitter_profile_image) {
        revalidateTag(publicProfileCacheTag(account.twitter_username ?? ''))
        await runTeamIdentityTripwire(supabase, account, {
          username: account.twitter_username,
          name: account.twitter_name,
          avatar: photo
        })
      }
      await recordIdentity(supabase, {
        userId: account.id,
        provider: 'google',
        providerUserId: profile.sub,
        email: profile.email
      })
      await ensureHouseEntitlements(supabase, account)

      const response = leaveOAuth(`${appUrl}${account.onboarded_at ? '/dashboard' : '/welcome'}`)
      response.cookies.delete('cribble_invite')
      response.cookies.delete(SIGNUP_INTENT_COOKIE)
      response.cookies.delete(PENDING_SIGNUP_COOKIE)
      const signedIn = await startSession(supabase, response, account.id)
      if (!signedIn) return fail('session_creation_failed')
      response.cookies.set(LAST_PROVIDER_COOKIE, 'google', lastProviderCookieOptions())
      return response
    }

    // Anything but a clear "no such account" is not a new user.
    if (lookup.status !== 'none') return fail('google_user_lookup_failed')

    const inviteCookie = request.cookies.get('cribble_invite')?.value
    const intentCookie = request.cookies.get(SIGNUP_INTENT_COOKIE)?.value

    // Checked again on submit. Asking here spares a phone visitor a form
    // that would only end in the same handoff.
    if (decideNewSignup(request).action === 'handoff') {
      const response = leaveOAuth(
        loginUrl(appUrl, { invite: linkableInvite(inviteCookie), handoff: true })
      )
      response.cookies.delete('cribble_invite')
      response.cookies.delete(SIGNUP_INTENT_COOKIE)
      return response
    }

    // The invite and intent are read when the form is submitted, so they
    // have to last as long as it does.
    const cookie = {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: PENDING_SIGNUP_MAX_AGE
    } as const
    const response = leaveOAuth(`${appUrl}/signup/complete`)
    response.cookies.set(PENDING_SIGNUP_COOKIE, sealPendingSignup(profile), cookie)
    if (inviteCookie) response.cookies.set('cribble_invite', inviteCookie, cookie)
    if (intentCookie) response.cookies.set(SIGNUP_INTENT_COOKIE, intentCookie, cookie)
    return response
  } catch (err) {
    console.error('Google OAuth callback error:', err)
    return fail('google_callback_failed')
  }
}

/** A redirect out of a finished OAuth round trip, whose cookies are spent. */
function leaveOAuth(url: string): NextResponse {
  const response = NextResponse.redirect(url)
  response.cookies.delete(GOOGLE_STATE_COOKIE)
  response.cookies.delete(GOOGLE_VERIFIER_COOKIE)
  return response
}
