import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { resolveAppUrl } from '@/lib/appUrl'
import { cleanDisplayName } from '@/lib/auth/google'
import { checkHandle } from '@/lib/auth/handles'
import { accountIdFor, findAccount, recordIdentity } from '@/lib/auth/identities'
import {
  LAST_PROVIDER_COOKIE,
  lastProviderCookieOptions
} from '@/lib/auth/lastProvider'
import { openPendingSignup, PENDING_SIGNUP_COOKIE } from '@/lib/auth/pendingSignup'
import { startSession } from '@/lib/auth/session'
import { handleProblem } from '@/lib/auth/signupRules'
import { checkRateLimit, createRateLimitResponse, rateLimitConfigs } from '@/lib/rateLimit'
import {
  decideNewSignup,
  linkableInvite,
  loginUrl,
  SIGNUP_INTENT_COOKIE
} from '@/lib/signupIntent'
import {
  logSignupInviteRedemption,
  redeemedInviteId,
  redeemSignupInvite,
  releaseSignupInviteUse
} from '@/lib/signupInvite'
import { createServiceClient } from '@/lib/supabaseServer'
import { isUniqueViolation } from '@/lib/teamRoster'

export const dynamic = 'force-dynamic'

const supabase = createServiceClient()

const HANDLE_UNAVAILABLE = "That handle isn't available. Try another."
const TRY_AGAIN = 'Something went wrong on our side. Try again.'

const bodySchema = z.object({ handle: z.string(), name: z.string() })

/** Something to fix on the form, next to the field it is about. */
function refuse(status: number, error: string, field?: 'handle'): NextResponse {
  return NextResponse.json({ error, field }, { status })
}

/** The end of the signup, whichever way it went: { redirect } for the form
 *  to follow, and no cookies left behind. */
function leave(redirect: string): NextResponse {
  const response = NextResponse.json({ redirect })
  response.cookies.delete(PENDING_SIGNUP_COOKIE)
  response.cookies.delete('cribble_invite')
  response.cookies.delete(SIGNUP_INTENT_COOKIE)
  return response
}

async function enter(userId: number): Promise<NextResponse> {
  const response = leave('/welcome')
  const signedIn = await startSession(supabase, response, userId)
  if (!signedIn) return leave('/login?error=session_creation_failed')
  response.cookies.set(LAST_PROVIDER_COOKIE, 'google', lastProviderCookieOptions())
  return response
}

// POST /api/auth/google/complete { handle, name }
// Creates the account behind /signup/complete. Who it is for comes from the
// sealed cookie the Google callback set, never from the request body.
export async function POST(request: NextRequest) {
  const profile = openPendingSignup(request.cookies.get(PENDING_SIGNUP_COOKIE)?.value)
  if (!profile) return leave('/login?error=google_signup_expired')

  // Per Google account rather than per address, which a campus shares.
  const rateLimitResult = checkRateLimit(
    request,
    rateLimitConfigs.api,
    `google-complete:${profile.sub}`
  )
  if (!rateLimitResult.success) {
    return NextResponse.json(
      { error: 'Too many attempts. Wait a minute and try again.' },
      { status: 429, headers: createRateLimitResponse(rateLimitResult) }
    )
  }

  try {
    const body = bodySchema.safeParse(await request.json().catch(() => null))
    if (!body.success) return refuse(400, TRY_AGAIN)

    // Submitted twice, or the first answer never arrived: sign in to that
    // account.
    const lookup = await findAccount(supabase, 'google', profile.sub)
    if (lookup.status === 'found') {
      return lookup.user.status === 'banned'
        ? leave('/login?error=account_banned')
        : await enter(lookup.user.id)
    }
    if (lookup.status !== 'none') return refuse(503, TRY_AGAIN)

    const inviteCookie = request.cookies.get('cribble_invite')?.value
    const decision = decideNewSignup(request)
    if (decision.action === 'handoff') {
      return leave(
        loginUrl(resolveAppUrl(request), { invite: linkableInvite(inviteCookie), handoff: true })
      )
    }

    const handle = body.data.handle.trim()
    const problem = handleProblem(handle)
    if (problem) return refuse(400, problem, 'handle')
    const status = await checkHandle(supabase, handle)
    if (status === 'unknown') return refuse(503, TRY_AGAIN)
    if (status === 'unavailable') return refuse(409, HANDLE_UNAVAILABLE, 'handle')

    // As in the other callbacks, an invite that doesn't redeem never costs
    // the signup.
    const inviteCodeId = redeemedInviteId(await redeemSignupInvite(supabase, inviteCookie))

    const { data: created, error: insertError } = await supabase
      .from('users')
      .insert({
        twitter_id: accountIdFor('google', profile.sub),
        twitter_access_token: '',
        twitter_username: handle,
        twitter_name: cleanDisplayName(body.data.name) || handle,
        twitter_profile_image: profile.picture,
        metadata: decision.metadata,
        created_at: new Date().toISOString(),
        last_login: new Date().toISOString()
      })
      .select('id')
      .single()
    if (insertError) {
      if (inviteCodeId) await releaseSignupInviteUse(supabase, inviteCodeId)
      if (isUniqueViolation(insertError)) {
        // Beaten to it since the checks above: by a second submit of this
        // form, or by someone else taking the handle.
        const winner = await findAccount(supabase, 'google', profile.sub)
        if (winner.status === 'found') return await enter(winner.user.id)
        if (winner.status === 'none') return refuse(409, HANDLE_UNAVAILABLE, 'handle')
      }
      console.error('Failed to create Google user:', insertError)
      return refuse(500, TRY_AGAIN)
    }

    if (inviteCodeId) await logSignupInviteRedemption(supabase, inviteCodeId, created.id)
    await recordIdentity(supabase, {
      userId: created.id,
      provider: 'google',
      providerUserId: profile.sub,
      email: profile.email
    })
    return await enter(created.id)
  } catch (err) {
    console.error('Google signup error:', err)
    return refuse(500, TRY_AGAIN)
  }
}
