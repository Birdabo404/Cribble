import { NextRequest, NextResponse } from 'next/server'
import { checkHandle } from '@/lib/auth/handles'
import { openPendingSignup, PENDING_SIGNUP_COOKIE } from '@/lib/auth/pendingSignup'
import { handleProblem } from '@/lib/auth/signupRules'
import { checkRateLimit, createRateLimitResponse, rateLimitConfigs } from '@/lib/rateLimit'
import { createServiceClient } from '@/lib/supabaseServer'

export const dynamic = 'force-dynamic'

const supabase = createServiceClient()

// GET /api/auth/google/handle?handle=maria → { available }
// Live feedback for the signup form, open only to someone filling it in. The
// answer can be out of date by the time they submit, so that checks again.
export async function GET(request: NextRequest) {
  const profile = openPendingSignup(request.cookies.get(PENDING_SIGNUP_COOKIE)?.value)
  if (!profile) {
    return NextResponse.json({ error: 'No sign-up in progress' }, { status: 401 })
  }

  // Per Google account rather than per address, which a campus shares.
  const rateLimitResult = checkRateLimit(
    request,
    rateLimitConfigs.api,
    `google-handle:${profile.sub}`
  )
  if (!rateLimitResult.success) {
    return NextResponse.json(
      { error: 'Too many checks. Wait a moment.' },
      { status: 429, headers: createRateLimitResponse(rateLimitResult) }
    )
  }

  const handle = request.nextUrl.searchParams.get('handle') ?? ''
  const problem = handleProblem(handle)
  if (problem) return NextResponse.json({ error: problem }, { status: 400 })

  const status = await checkHandle(supabase, handle)
  if (status === 'unknown') {
    return NextResponse.json({ error: 'Could not check that handle' }, { status: 503 })
  }
  return NextResponse.json({ available: status === 'available' })
}
