import { NextRequest, NextResponse } from 'next/server'
import {
  checkRateLimit,
  createRateLimitResponse,
  rateLimitConfigs
} from '@/lib/rateLimit'
import { getSessionUserId } from '@/lib/sessionAuth'
import { createServiceClient } from '@/lib/supabaseServer'
import { computeWrap, WRAP_2026_RANGE } from '@/lib/wrapped/computeWrap'

export const dynamic = 'force-dynamic'

const NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' }

function clientIp(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for')
  const realIp = request.headers.get('x-real-ip')
  return forwarded?.split(',')[0]?.trim() || realIp?.trim() || 'unknown'
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ year: string }> }
) {
  const rateLimitResult = checkRateLimit(
    request,
    rateLimitConfigs.api,
    `${clientIp(request)}:/api/wrapped/[year]`
  )
  if (!rateLimitResult.success) {
    const headers = createRateLimitResponse(rateLimitResult)
    headers.set('Cache-Control', 'private, no-store')
    return NextResponse.json(
      { error: 'Too many requests' },
      { status: 429, headers }
    )
  }

  const { year } = await params
  if (year !== '2026') {
    return NextResponse.json(
      { error: 'Not found' },
      { status: 404, headers: NO_STORE_HEADERS }
    )
  }

  const session = await getSessionUserId(request)
  if (!session.ok) {
    return NextResponse.json(
      { error: session.error },
      { status: session.status, headers: NO_STORE_HEADERS }
    )
  }

  try {
    const supabase = createServiceClient()
    const wrap = await computeWrap(supabase, session.userId, WRAP_2026_RANGE)
    return NextResponse.json(wrap, { status: 200, headers: NO_STORE_HEADERS })
  } catch (error) {
    console.error('[Wrapped] /api/wrapped/2026 failed:', error)
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500, headers: NO_STORE_HEADERS }
    )
  }
}
