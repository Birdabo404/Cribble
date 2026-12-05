import { NextRequest, NextResponse } from 'next/server'
import { fetchDailyActivity } from '@/lib/activityServer'
import { createServiceClient } from '@/lib/supabaseServer'
import { getSessionUserId } from '@/lib/sessionAuth'

export const dynamic = 'force-dynamic'

const supabase = createServiceClient()

export async function GET(request: NextRequest) {
  try {
    const session = await getSessionUserId(request)
    if (!session.ok) {
      return NextResponse.json(
        { success: false, error: session.error },
        { status: session.status }
      )
    }

    const { searchParams } = new URL(request.url)
    const days = Math.min(
      365,
      Math.max(1, parseInt(searchParams.get('days') || '84', 10) || 84)
    )

    const activityData = await fetchDailyActivity(supabase, session.userId, days)
    if (!activityData) {
      return NextResponse.json({
        success: true,
        activity: [],
        stats: { totalScore: 0, daysWithActivity: 0, averageScore: 0, totalDays: days }
      })
    }

    const totalScore = activityData.reduce((sum, d) => sum + d.score, 0)
    const daysWithActivity = activityData.filter((d) => d.score > 0).length
    const averageScore =
      daysWithActivity > 0 ? Math.round(totalScore / daysWithActivity) : 0

    return NextResponse.json({
      success: true,
      activity: activityData,
      stats: {
        totalScore,
        daysWithActivity,
        averageScore,
        totalDays: days
      }
    })
  } catch (error) {
    console.error('[Activity API] Error:', error)
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    )
  }
}
