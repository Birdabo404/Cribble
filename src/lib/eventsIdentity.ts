import type { SupabaseClient } from '@supabase/supabase-js'

export type EventsIdentityColumn = 'twitter_user_id' | 'user_id'

type ProbeOutcome = 'supported' | 'unsupported' | 'error'

let cachedColumn: EventsIdentityColumn | null | undefined
let inflight: Promise<EventsIdentityColumn | null> | null = null
let cachedUserIdUuidMode: boolean | undefined
let userIdUuidInflight: Promise<boolean> | null = null

/** Reset module-level probe cache (intended for tests). */
export function resetEventsIdentityCache(): void {
  cachedColumn = undefined
  inflight = null
  cachedUserIdUuidMode = undefined
  userIdUuidInflight = null
}

function isUnsupportedColumnError(message: string) {
  const m = message.toLowerCase()
  return (
    (m.includes('column') && m.includes('does not exist')) ||
    m.includes('invalid input syntax') ||
    m.includes('operator does not exist')
  )
}

async function probeColumn(
  supabase: SupabaseClient,
  column: EventsIdentityColumn
): Promise<ProbeOutcome> {
  // Use a sentinel ID that should never match a real user row.
  const { error } = await supabase
    .from('events_raw')
    .select('id')
    .eq(column, -1)
    .limit(1)

  if (!error) return 'supported'
  if (isUnsupportedColumnError(error.message || '')) return 'unsupported'

  console.warn(`[eventsIdentity] Probe failed for ${column}:`, error.message)
  return 'error'
}

async function userIdAcceptsUuidValue(supabase: SupabaseClient): Promise<boolean> {
  if (cachedUserIdUuidMode !== undefined) return cachedUserIdUuidMode
  if (userIdUuidInflight) return userIdUuidInflight

  const run = (async (): Promise<boolean> => {
    const { error } = await supabase
      .from('events_raw')
      .select('id')
      .eq('user_id', '00000000-0000-0000-0000-000000000000')
      .limit(1)

    if (!error) {
      cachedUserIdUuidMode = true
      return true
    }
    if (isUnsupportedColumnError(error.message || '')) {
      cachedUserIdUuidMode = false
      return false
    }

    // Transient DB error: do NOT cache false for the lifetime of the instance.
    console.warn('[eventsIdentity] UUID probe failed for user_id:', error.message)
    return false
  })()

  userIdUuidInflight = run
  try {
    return await run
  } finally {
    if (userIdUuidInflight === run) userIdUuidInflight = null
  }
}

export function toCompatUserUuid(userId: number) {
  const normalized = Math.max(0, Math.trunc(userId))
    .toString()
    .padStart(12, '0')
    .slice(-12)
  return `00000000-0000-0000-0000-${normalized}`
}

/**
 * Determine which integer user identity column can be safely used with events_raw.
 *
 * Priority:
 * 1) twitter_user_id (legacy column seen in some Supabase projects)
 * 2) user_id (expected by current migrations)
 *
 * Transient DB errors are never cached so a cold-start outage cannot poison
 * an instance permanently after Postgres recovers.
 */
export async function getEventsIdentityColumn(
  supabase: SupabaseClient
): Promise<EventsIdentityColumn | null> {
  if (cachedColumn !== undefined) return cachedColumn
  if (inflight) return inflight

  const run = (async (): Promise<EventsIdentityColumn | null> => {
    const twitterProbe = await probeColumn(supabase, 'twitter_user_id')
    switch (twitterProbe) {
      case 'supported':
        cachedColumn = 'twitter_user_id'
        return 'twitter_user_id'
      case 'error':
        return null
      case 'unsupported':
        break
      default: {
        const exhaustive: never = twitterProbe
        throw new Error(`Unhandled probe outcome: ${String(exhaustive)}`)
      }
    }

    const userIdProbe = await probeColumn(supabase, 'user_id')
    switch (userIdProbe) {
      case 'supported':
        cachedColumn = 'user_id'
        return 'user_id'
      case 'unsupported':
        cachedColumn = null
        return null
      case 'error':
        return null
      default: {
        const exhaustive: never = userIdProbe
        throw new Error(`Unhandled probe outcome: ${String(exhaustive)}`)
      }
    }
  })()

  inflight = run
  try {
    return await run
  } finally {
    if (inflight === run) inflight = null
  }
}

export async function applyEventsUserEq<T>(
  supabase: SupabaseClient,
  query: T,
  userId: number
): Promise<{ query: T; column: EventsIdentityColumn | null }> {
  const column = await getEventsIdentityColumn(supabase)
  if (!column) return { query, column: null }
  return {
    // Supabase query builder lacks dynamic column typing for schema-compat layer.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    query: (query as any).eq(column, userId) as T,
    column
  }
}

export async function buildEventsUserInsertFields(
  supabase: SupabaseClient,
  userId: number
): Promise<Record<string, string | number>> {
  const column = await getEventsIdentityColumn(supabase)
  if (!column) {
    // Fallback to user_id so local dev databases keep working.
    return { user_id: userId }
  }

  if (column === 'twitter_user_id') {
    const payload: Record<string, string | number> = { twitter_user_id: userId }
    // Some Supabase projects keep user_id as UUID + NOT NULL. Populate it with
    // a deterministic compatibility UUID so inserts don't fail.
    if (await userIdAcceptsUuidValue(supabase)) {
      payload.user_id = toCompatUserUuid(userId)
    }
    return payload
  }

  return { user_id: userId }
}
