import { NextRequest, NextResponse } from 'next/server'
import { getSessionUserId } from '@/lib/sessionAuth'
import { createServiceClient } from '@/lib/supabaseServer'
import {
  checkDistributedRateLimit,
  checkRateLimit,
  createRateLimitResponse,
  rateLimitConfigs
} from '@/lib/rateLimit'
import { buildDailyUsageCsv } from '@/lib/dashboard/csv'
import {
  computeDailyCsvRows,
  loadDashboardAnalyticsBundle
} from '@/lib/dashboard/analytics'
import { getDashboardRangeWindow, parseDashboardRangeKey } from '@/lib/dashboard/range'
import { resolveDashboardTimeZoneFromDb } from '@/lib/dashboard/timezone'

export const dynamic = 'force-dynamic'

const PRIVATE_NO_STORE = {
  'Cache-Control': 'private, no-store'
}

async function checkExportLimit(request: NextRequest, userId: number) {
  const key = `analytics-export:${userId}`
  if (typeof checkDistributedRateLimit === 'function') {
    return checkDistributedRateLimit(
      request,
      rateLimitConfigs.analyticsExport,
      key
    )
  }
  return checkRateLimit(request, rateLimitConfigs.analyticsExport, key)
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

    const limit = await checkExportLimit(request, session.userId)
    if (!limit.success) {
      const rateHeaders = createRateLimitResponse(limit)
      rateHeaders.set('Cache-Control', 'private, no-store')
      return NextResponse.json(
        { success: false, error: 'Too many export requests. Please try again later.' },
        { status: 429, headers: rateHeaders }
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

    const bundle = await loadDashboardAnalyticsBundle(
      supabase,
      session.userId,
      window,
      timezoneResolution,
      nowMs
    )

    const csvRows = computeDailyCsvRows({
      daily: bundle.data.daily,
      window,
      timezone: bundle.data.timezone,
      sessions: bundle.sessions,
      agentRows: bundle.agentRows,
      hasAgentUsage: bundle.data.tokens !== null
    })
    const body = buildDailyUsageCsv(csvRows)

    const filename = `cribble-usage-${bundle.data.range.start}-to-${bundle.data.range.end}.csv`

    return new NextResponse(body, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'private, no-store'
      }
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error('[UserAnalyticsExport] Export failed:', message)
    return NextResponse.json(
      { success: false, error: 'Failed to export usage' },
      { status: 500, headers: PRIVATE_NO_STORE }
    )
  }
}
