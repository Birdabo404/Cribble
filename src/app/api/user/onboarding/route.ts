import { NextRequest, NextResponse } from 'next/server'
import { parseCountMode } from '@/lib/countMode'
import { grantBetaTesterPlate } from '@/lib/entitlementGrant'
import { readFirstSignal } from '@/lib/firstSignal'
import { isRoleId } from '@/lib/roles'
import { createServiceClient } from '@/lib/supabaseServer'
import { getSessionUserId } from '@/lib/sessionAuth'

export const dynamic = 'force-dynamic'

const supabase = createServiceClient()

const GOALS = [
  'learn',
  'build',
  'research',
  'work',
  'hobby',
  'other'
] as const
type Goal = (typeof GOALS)[number]

const TOOLS = [
  'chatgpt',
  'claude',
  'gemini',
  'grok',
  'perplexity',
  'deepseek',
  'cursor',
  'claude-code',
  'codex',
  'copilot',
  'windsurf',
  'v0',
  'lovable',
  'bolt',
  'replit',
  'midjourney',
  'other'
] as const

// "team" is an early-access flag for company accounts — the user still
// tracks solo for now, but we record the intent for when team boards ship.
const ACCOUNT_TYPES = ['solo', 'team'] as const
type AccountType = (typeof ACCOUNT_TYPES)[number]

interface OnboardingPayload {
  role?: string | null
  goal?: Goal | null
  topTools?: string[]
  accountType?: AccountType | null
  countMode?: string | null
  referralSource?: string | null
  newsletter?: boolean
}

const sanitizeString = (v: unknown, max = 80) => {
  if (typeof v !== 'string') return null
  const trimmed = v.trim().slice(0, max)
  return trimmed.length > 0 ? trimmed : null
}

export async function GET(req: NextRequest) {
  const auth = await getSessionUserId(req)
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  // ExtensionGate reads this on every app entry; only the rank reveal needs
  // the board, so the standing is opt-in.
  const withStanding = req.nextUrl.searchParams.get('standing') === '1'

  const [{ data: user, error }, firstSignal] = await Promise.all([
    supabase
      .from('users')
      .select(
        'id, twitter_username, user_type, onboarded_at, metadata, created_at, last_extension_sync, active_device_uuid'
      )
      .eq('id', auth.userId)
      .single(),
    readFirstSignal(supabase, auth.userId, { withStanding })
  ])

  if (error || !user) {
    return NextResponse.json({ error: 'User not found' }, { status: 404 })
  }

  return NextResponse.json({
    onboarded: !!user.onboarded_at,
    // The welcome wizard registers the extension device itself now, and
    // /api/extension/sync wants the numeric owner id in the body.
    userId: user.id,
    username: user.twitter_username || null,
    role: user.user_type || null,
    metadata: user.metadata || {},
    createdAt: user.created_at || null,
    // Ever-linked (a past sync or a bound device). The extension gate
    // accepts this in place of a live handshake on browsers that can't
    // install the extension. An empty registration sets it, so it says
    // nothing about whether anything was ever tracked: firstSignal does.
    extensionLinked: !!(user.last_extension_sync || user.active_device_uuid),
    firstSignal
  })
}

export async function POST(req: NextRequest) {
  const auth = await getSessionUserId(req)
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  let body: OnboardingPayload
  try {
    body = (await req.json()) as OnboardingPayload
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const role: string | null = isRoleId(body.role) ? body.role : null

  const goal: Goal | null =
    body.goal && (GOALS as readonly string[]).includes(body.goal)
      ? (body.goal as Goal)
      : null

  const topTools = Array.isArray(body.topTools)
    ? body.topTools
        .filter((t): t is string => typeof t === 'string')
        .filter((t) => (TOOLS as readonly string[]).includes(t))
        .slice(0, 8)
    : []

  const accountType: AccountType =
    body.accountType &&
    (ACCOUNT_TYPES as readonly string[]).includes(body.accountType)
      ? body.accountType
      : 'solo'

  // Unlike the fields above, count_mode is only written when the body
  // carries a valid value: clients predating the count stage don't send
  // it, and their saves must not clobber a previously stored choice.
  const countMode = parseCountMode(body.countMode)

  const referralSource = sanitizeString(body.referralSource, 60)
  const newsletter = body.newsletter === true

  // Fetch current metadata so we don't blow it away on subsequent saves.
  const { data: existing } = await supabase
    .from('users')
    .select('metadata')
    .eq('id', auth.userId)
    .single()

  const merged = {
    ...(existing?.metadata && typeof existing.metadata === 'object'
      ? existing.metadata
      : {}),
    role,
    goal,
    top_tools: topTools,
    account_type: accountType,
    referral_source: referralSource,
    newsletter,
    onboarding_version: 2,
    ...(countMode !== null ? { count_mode: countMode } : {})
  }

  const { error: updateError } = await supabase
    .from('users')
    .update({
      user_type: role,
      onboarded_at: new Date().toISOString(),
      metadata: merged
    })
    .eq('id', auth.userId)

  if (updateError) {
    console.error('[onboarding] update failed:', updateError)
    return NextResponse.json(
      { error: 'Failed to save onboarding answers' },
      { status: 500 }
    )
  }

  // Invite-code signups get the beta tester plate the moment they finish
  // welcome. Idempotent and never throws, so re-saving onboarding can't
  // double-grant and a failed gift can't fail the save.
  await grantBetaTesterPlate(supabase, auth.userId)

  return NextResponse.json({ ok: true, onboarded: true })
}
