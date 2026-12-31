import { revalidateTag } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabaseServer'
import crypto from 'crypto'
import { resolveAppUrl, resolveGithubRedirectUri } from '@/lib/appUrl'
import { isAllowlistedAdmin } from '@/lib/adminAuth'
import { findAccount, recordIdentity } from '@/lib/auth/identities'
import {
  LAST_PROVIDER_COOKIE,
  lastProviderCookieOptions
} from '@/lib/auth/lastProvider'
import { ensureHouseEntitlements } from '@/lib/houseEntitlements'
import { publicProfileCacheTag } from '@/lib/publicProfile'
import { checkRateLimit, rateLimitConfigs } from '@/lib/rateLimit'
import { runTeamIdentityTripwire } from '@/lib/teamTripwire'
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

export const dynamic = 'force-dynamic'

const supabase = createServiceClient()

export async function GET(request: NextRequest) {
  const appUrl = resolveAppUrl(request)

  // Same convention as the init route: OAuth callbacks are navigations, so
  // rate-limited attempts land on /login with an error instead of a raw 429.
  const rateLimitResult = checkRateLimit(request, rateLimitConfigs.auth)
  if (!rateLimitResult.success) {
    return NextResponse.redirect(`${appUrl}/login?error=github_rate_limited`)
  }

  try {
    const { searchParams } = new URL(request.url)
    const code = searchParams.get('code')
    const state = searchParams.get('state')
    const error = searchParams.get('error')

    if (error) {
      console.error('GitHub OAuth error:', error)
      return NextResponse.redirect(`${appUrl}/login?error=github_oauth_denied`)
    }
    if (!code) {
      return NextResponse.redirect(`${appUrl}/login?error=github_missing_code`)
    }

    const storedState = request.cookies.get('github_oauth_state')?.value
    if (!storedState || storedState !== state) {
      return NextResponse.redirect(`${appUrl}/login?error=github_invalid_state`)
    }

    // Exchange code for token
    const redirectUri = resolveGithubRedirectUri(request, appUrl)

    const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        client_id: process.env.GITHUB_CLIENT_ID!,
        client_secret: process.env.GITHUB_CLIENT_SECRET!,
        code,
        redirect_uri: redirectUri
      })
    })

    if (!tokenRes.ok) {
      // Never log the response body: it can carry tokens or account details.
      console.error(`GitHub token exchange failed with status ${tokenRes.status}`)
      return NextResponse.redirect(`${appUrl}/login?error=github_token_failed`)
    }

    const tokenData = await tokenRes.json()
    const accessToken = tokenData.access_token
    if (!accessToken) {
      return NextResponse.redirect(`${appUrl}/login?error=github_no_token`)
    }

    // Fetch user profile
    const userRes = await fetch('https://api.github.com/user', {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/vnd.github+json' }
    })
    if (!userRes.ok) {
      // Never log the response body: it can carry tokens or account details.
      console.error(`GitHub user fetch failed with status ${userRes.status}`)
      return NextResponse.redirect(`${appUrl}/login?error=github_user_failed`)
    }
    const ghUser = await userRes.json()

    const providerId = String(ghUser.id)
    const username = ghUser.login || `gh_${providerId}`
    const displayName = ghUser.name || username
    const avatar = ghUser.avatar_url || ''

    const lookup = await findAccount(supabase, 'github', providerId)
    if (lookup.status === 'failed') {
      // Not the same as "no account": reading an outage that way would tell
      // a returning user on a phone that they have to sign up.
      return NextResponse.redirect(`${appUrl}/login?error=github_user_lookup_failed`)
    }
    if (lookup.status === 'conflict') {
      return NextResponse.redirect(`${appUrl}/login?error=github_account_conflict`)
    }

    let user
    if (lookup.status === 'found') {
      const existingUser = lookup.user

      // Banned accounts stop at the door: no profile refresh, no session.
      // (Their live sessions were already destroyed when the ban landed.)
      if (existingUser.status === 'banned') {
        return NextResponse.redirect(`${appUrl}/login?error=account_banned`)
      }

      // Deliberately not storing the GitHub access token: the app never uses
      // it after login, so persisting it would only widen the blast radius of
      // a database leak. Empty string (the column is NOT NULL) also scrubs
      // tokens stored by older versions.
      const { data: updated, error: updateError } = await supabase
        .from('users')
        .update({
          twitter_access_token: '',
          twitter_username: username,
          twitter_name: displayName,
          twitter_profile_image: avatar,
          last_login: new Date().toISOString(),
          // Keep the env allowlist as a recovery path: admins listed in
          // ADMIN_USERNAMES regain the flag on every login.
          ...(isAllowlistedAdmin(username) ? { is_admin: true } : {})
        })
        .eq('id', existingUser.id)
        .select()
        .single()
      if (updateError) {
        console.error('Failed to update GitHub user:', updateError)
        return NextResponse.redirect(`${appUrl}/login?error=github_user_update_failed`)
      }
      user = updated

      // The update above is the only path that refreshes handle, display
      // name and avatar — bust the cached public profile (old handle too,
      // when it changed) so the refreshed identity shows up right away.
      revalidateTag(publicProfileCacheTag(username))
      const previousHandle = existingUser.twitter_username ?? ''
      if (previousHandle && previousHandle.toLowerCase() !== username.toLowerCase()) {
        revalidateTag(publicProfileCacheTag(previousHandle))
      }

      // Anti-impersonation tripwire: the update above re-synced handle,
      // display name and avatar from GitHub — if this account is an
      // APPROVED team and any of them genuinely changed, its approval
      // drops back to pending and staff are alerted. Never throws; a
      // tripwire failure must not break login.
      await runTeamIdentityTripwire(supabase, existingUser, {
        username,
        name: displayName,
        avatar
      })
    } else {
      const inviteCookie = request.cookies.get('cribble_invite')?.value

      // Decided before the invite redeems, so a handoff leaves the code
      // unspent for the desktop signup it is carried to.
      const decision = decideNewSignup(request)
      if (decision.action === 'handoff') {
        const response = NextResponse.redirect(
          loginUrl(appUrl, { invite: linkableInvite(inviteCookie), handoff: true })
        )
        response.cookies.delete('github_oauth_state')
        response.cookies.delete('cribble_invite')
        response.cookies.delete(SIGNUP_INTENT_COOKIE)
        return response
      }

      // Open signup. A cribble_invite cookie still redeems — staff keys
      // and friend referrals both land here so referral points still pay —
      // but one that doesn't never costs the signup.
      const inviteCodeId = redeemedInviteId(
        await redeemSignupInvite(supabase, inviteCookie)
      )

      const { data: created, error: insertError } = await supabase
        .from('users')
        .insert({
          twitter_id: providerId,
          twitter_access_token: '',
          twitter_username: username,
          twitter_name: displayName,
          twitter_profile_image: avatar,
          is_admin: isAllowlistedAdmin(username),
          metadata: decision.metadata,
          created_at: new Date().toISOString(),
          last_login: new Date().toISOString()
        })
        .select()
        .single()
      if (insertError) {
        console.error('Failed to create GitHub user:', insertError)
        if (inviteCodeId) await releaseSignupInviteUse(supabase, inviteCodeId)
        return NextResponse.redirect(`${appUrl}/login?error=github_user_create_failed`)
      }
      user = created

      if (inviteCodeId) {
        await logSignupInviteRedemption(supabase, inviteCodeId, created.id)
      }
    }

    await recordIdentity(supabase, {
      userId: user.id,
      provider: 'github',
      providerUserId: providerId
    })

    // House complimentary Pro / Team — never billed. Re-applies on every
    // login if Dodo, an admin action, or the tripwire knocked the row
    // off. Never throws.
    await ensureHouseEntitlements(supabase, user)

    // Create session
    const sessionToken = crypto.randomUUID()
    const { error: sessionError } = await supabase
      .from('user_sessions')
      .insert({
        user_id: user.id,
        session_token: sessionToken,
        expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        created_at: new Date().toISOString()
      })

    if (sessionError) {
      console.error('Failed to create session (github):', sessionError)
      return NextResponse.redirect(`${appUrl}/login?error=session_creation_failed`)
    }

    // Land every successful login on /welcome. That page plays the boot
    // animation, then either runs the onboarding wizard (first-time users)
    // or bounces straight to the dashboard (returning users).
    const response = NextResponse.redirect(`${appUrl}/welcome`)
    response.cookies.set('cribble_session', sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 30 * 24 * 60 * 60
    })
    response.cookies.set(LAST_PROVIDER_COOKIE, 'github', lastProviderCookieOptions())
    response.cookies.delete('github_oauth_state')
    response.cookies.delete('cribble_invite')
    response.cookies.delete(SIGNUP_INTENT_COOKIE)
    return response
  } catch (err) {
    console.error('GitHub OAuth callback error:', err)
    return NextResponse.redirect(`${appUrl}/login?error=github_callback_failed`)
  }
}
