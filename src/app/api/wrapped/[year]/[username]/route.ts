import { NextRequest, NextResponse } from 'next/server'
import {
  PROFILE_USERNAME_RE,
  readAccountIsPrivate
} from '@/lib/publicProfile'
import {
  checkRateLimit,
  createRateLimitResponse,
  rateLimitConfigs
} from '@/lib/rateLimit'
import { createServiceClient } from '@/lib/supabaseServer'
import { hasBurnBoardConsent } from '@/lib/teamHiringServer'
import { computePersona } from '@/lib/wrapped/aggregate'
import { computeWrap, WRAP_2026_RANGE } from '@/lib/wrapped/computeWrap'
import type { WrapData } from '@/lib/wrapped/types'

export const dynamic = 'force-dynamic'

const NOT_FOUND_HEADERS = { 'Cache-Control': 'public, s-maxage=60' }
const PUBLIC_HEADERS = {
  'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600'
}

function clientIp(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for')
  const realIp = request.headers.get('x-real-ip')
  return forwarded?.split(',')[0]?.trim() || realIp?.trim() || 'unknown'
}

function notFound() {
  return NextResponse.json(
    { error: 'Not found' },
    { status: 404, headers: NOT_FOUND_HEADERS }
  )
}

async function readBurnBoardOptIn(
  supabase: ReturnType<typeof createServiceClient>,
  userId: number
): Promise<boolean> {
  try {
    const { data, error } = await supabase
      .from('agent_usage_sharing')
      .select('leaderboard_enabled, consent_version')
      .eq('user_id', userId)
      .maybeSingle()

    if (error || !data) return false
    const row = data as {
      leaderboard_enabled?: unknown
      consent_version?: number | string | null
    }
    return hasBurnBoardConsent({
      leaderboard_enabled: row.leaderboard_enabled === true,
      consent_version: row.consent_version ?? null
    })
  } catch (error) {
    console.warn('[Wrapped] Burn Board opt-in lookup failed:', error)
    return false
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ year: string; username: string }> }
) {
  const rateLimitResult = checkRateLimit(
    request,
    rateLimitConfigs.api,
    `${clientIp(request)}:/api/wrapped/[year]/[username]`
  )
  if (!rateLimitResult.success) {
    const headers = createRateLimitResponse(rateLimitResult)
    headers.set('Cache-Control', 'private, no-store')
    return NextResponse.json(
      { error: 'Too many requests' },
      { status: 429, headers }
    )
  }

  const { year, username } = await params
  const trimmedUsername = (username || '').trim()
  if (year !== '2026' || !PROFILE_USERNAME_RE.test(trimmedUsername)) {
    return notFound()
  }

  const supabase = createServiceClient()
  const escaped = trimmedUsername.replace(/([%_\\])/g, '\\$1')

  type PublicWrapUserRow = {
    id: number
    twitter_username: string | null
    twitter_name: string | null
    twitter_profile_image: string | null
    subscription_tier: string | null
    status: string | null
    metadata: Record<string, unknown> | null
  }

  let user: PublicWrapUserRow | null = null

  try {
    const { data, error } = await supabase
      .from('users')
      .select(
        'id, twitter_username, twitter_name, twitter_profile_image, subscription_tier, status, metadata'
      )
      .ilike('twitter_username', escaped)
      .limit(1)
      .maybeSingle()

    if (error || !data) return notFound()
    user = data as unknown as PublicWrapUserRow
  } catch (error) {
    console.error('[Wrapped] Username lookup failed:', error)
    return notFound()
  }

  if (
    !user ||
    readAccountIsPrivate(user.metadata) === true ||
    (user.status !== null && user.status !== 'active')
  ) {
    return notFound()
  }

  try {
    const [wrap, optedInToBurnBoard] = await Promise.all([
      computeWrap(supabase, user.id, WRAP_2026_RANGE),
      readBurnBoardOptIn(supabase, user.id)
    ])

    const publicWrap: WrapData = optedInToBurnBoard
      ? wrap
      : {
          ...wrap,
          tokens: null,
          busiestDay: wrap.busiestDay
            ? { ...wrap.busiestDay, tokens: 0 }
            : null,
          daily: wrap.daily.map((day) => ({ ...day, tokens: 0 })),
          persona: computePersona({
            empty: wrap.empty,
            totals: wrap.totals,
            tokens: null,
            peakHour: wrap.peakHour,
            topTools: wrap.topTools
          })
        }

    return NextResponse.json(publicWrap, { status: 200, headers: PUBLIC_HEADERS })
  } catch (error) {
    console.error('[Wrapped] Public wrapped compute failed:', error)
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500, headers: NOT_FOUND_HEADERS }
    )
  }
}
