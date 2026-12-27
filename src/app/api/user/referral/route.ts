import { NextRequest, NextResponse } from 'next/server'
import { resolveShareOrigin } from '@/lib/appUrl'
import { ensureReferralCode, REFERRAL_CAP, REFERRAL_POINTS } from '@/lib/referrals'
import { fetchSeasonState } from '@/lib/seasonServer'
import { getSessionUserId } from '@/lib/sessionAuth'
import { createServiceClient } from '@/lib/supabaseServer'

export const dynamic = 'force-dynamic'

const supabase = createServiceClient()

export async function GET(request: NextRequest) {
  try {
    const session = await getSessionUserId(request)
    if (!session.ok) {
      return NextResponse.json({ error: session.error }, { status: session.status })
    }

    // The joined count is keyed on the code's id and both reads on the
    // season, so those resolve before the second phase.
    const [referral, seasonState] = await Promise.all([
      ensureReferralCode(supabase, session.userId),
      fetchSeasonState(supabase)
    ])
    if (!referral) {
      return NextResponse.json(
        { error: 'Failed to prepare referral code' },
        { status: 500 }
      )
    }

    // The live season, or during intermission the one that just closed.
    // grant_referral_reward (migration 078) resolves the same one.
    const season = seasonState.current

    const rewardsQuery = supabase
      .from('referral_rewards')
      .select('points')
      .eq('referrer_user_id', session.userId)

    // `joined` counts living redemptions, not invite_codes.use_count:
    // deleting a recruit SET NULLs invite_redemptions.user_id but never
    // decrements use_count, so the raw counter permanently overstates
    // JOINED relative to recruits who can still activate a reward.
    const joinedQuery = supabase
      .from('invite_redemptions')
      .select('id', { count: 'exact', head: true })
      .eq('invite_code_id', referral.id)
      .not('user_id', 'is', null)

    const [rewardsResult, joinedResult] = await Promise.all([
      season ? rewardsQuery.eq('season_id', season.id) : rewardsQuery.is('season_id', null),
      season
        ? joinedQuery.gte('redeemed_at', season.startsAt).lt('redeemed_at', season.endsAt)
        : joinedQuery
    ])

    if (rewardsResult.error) {
      console.error('[Referrals] Rewards read failed:', rewardsResult.error)
    }

    const rewards = rewardsResult.data ?? []

    let joined = joinedResult.count
    if (joinedResult.error || joined === null) {
      console.error('[Referrals] Joined count failed:', joinedResult.error)
      // use_count is a lifetime counter, so it only stands in when no
      // season scopes the stats; otherwise show the recruits we know of.
      joined = season ? rewards.length : referral.useCount
    }

    // Capped recruits are recorded with points=0. They joined, but
    // don't count as rewarded and never earn points.
    const rewarded = rewards.filter((row) => Number(row.points) > 0).length
    const pointsEarned = rewards.reduce((sum, row) => sum + Number(row.points || 0), 0)

    return NextResponse.json({
      code: referral.code,
      // Share origin, not request origin: this link is made to be posted
      // publicly, so it must be the canonical domain even from a dev box.
      link: `${resolveShareOrigin()}/join/${referral.code}`,
      stats: {
        joined,
        rewarded,
        pointsEarned,
        capRemaining: Math.max(0, REFERRAL_CAP - rewarded)
      },
      pointsPerRecruit: REFERRAL_POINTS,
      cap: REFERRAL_CAP,
      season: season
        ? { number: season.number, name: season.name, phase: seasonState.phase }
        : null
    })
  } catch (error) {
    console.error('[Referrals] GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
