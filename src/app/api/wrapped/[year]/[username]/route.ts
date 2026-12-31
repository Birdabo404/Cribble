import { NextRequest, NextResponse } from 'next/server'
import {
  PROFILE_USERNAME_RE,
  readAccountIsPrivate
} from '@/lib/publicProfile'
import { createServiceClient } from '@/lib/supabaseServer'
import { computeWrap, WRAP_2026_RANGE } from '@/lib/wrapped/computeWrap'

export const dynamic = 'force-dynamic'

const NOT_FOUND_HEADERS = { 'Cache-Control': 'public, s-maxage=60' }
const PUBLIC_HEADERS = {
  'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600'
}

function notFound() {
  return NextResponse.json(
    { error: 'Not found' },
    { status: 404, headers: NOT_FOUND_HEADERS }
  )
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ year: string; username: string }> }
) {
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
    const wrap = await computeWrap(supabase, user.id, WRAP_2026_RANGE)
    return NextResponse.json(wrap, { status: 200, headers: PUBLIC_HEADERS })
  } catch (error) {
    console.error('[Wrapped] Public wrapped compute failed:', error)
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500, headers: NOT_FOUND_HEADERS }
    )
  }
}
