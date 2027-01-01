import { NextRequest, NextResponse } from 'next/server'
import { getSessionUserId } from '@/lib/sessionAuth'
import { createServiceClient } from '@/lib/supabaseServer'
import { loadDashboardAnalytics } from '@/lib/dashboard/analytics'
import { getDashboardRangeWindow, parseDashboardRangeKey } from '@/lib/dashboard/range'
import { resolveDashboardTimeZoneFromDb } from '@/lib/dashboard/timezone'

export const dynamic = 'force-dynamic'

const PRIVATE_NO_STORE = {
  'Cache-Control': 'private, no-store'
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const session = await getSessionUserId(request)
    if (!session.ok) {
      return NextResponse.json(
        { success: false, error: session.error },
        { status: session.status, headers: PRIVATE_NO_STORE }
      )
    }

    const params = request.nextUrl.searchParams
    const parsedRange = parseDashboardRangeKey(
      params.has('range') ? params.get('range') : null
    )
    if (!parsedRange.ok) {
      return NextResponse.json(
        { success: false, error: parsedRange.error },
        { status: 400, headers: PRIVATE_NO_STORE }
      )
    }

    const nowMs = Date.now()
    const supabase = createServiceClient()

    const timezoneResolution = await resolveDashboardTimeZoneFromDb(
      supabase,
      session.userId,
      params.get('tz')
    )
    const window = getDashboardRangeWindow({
      rangeKey: parsedRange.key,
      timeZone: timezoneResolution.timeZone,
      nowMs
    })

    // Always scoped to the session user. Any userId query param is ignored.
    const response = await loadDashboardAnalytics(
      supabase,
      session.userId,
      window,
      timezoneResolution,
      nowMs
    )

    return NextResponse.json(response, { headers: PRIVATE_NO_STORE })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error('[UserAnalytics] Read failed:', message)
    return NextResponse.json(
      { success: false, error: 'Failed to load analytics' },
      { status: 500, headers: PRIVATE_NO_STORE }
    )
  }
}
