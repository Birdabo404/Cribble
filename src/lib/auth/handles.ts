import type { SupabaseClient } from '@supabase/supabase-js'
import { isAllowlistedAdmin } from '@/lib/adminAuth'
import { HANDLE_MAX, HANDLE_MIN } from '@/lib/auth/signupRules'
import { isHouseAccount } from '@/lib/houseEntitlements'
import { escapeLikePattern } from '@/lib/teamRoster'

// Handles for accounts that choose their own. GitHub and X vouch for theirs;
// nobody vouches for these, so they can't look official or match a handle
// that carries access or a plan.

const STAFF_SOUNDING = new Set([
  'admin',
  'administrator',
  'help',
  'mod',
  'moderator',
  'official',
  'owner',
  'root',
  'security',
  'staff',
  'support',
  'system'
])

function isReserved(handle: string): boolean {
  const name = handle.toLowerCase()
  return (
    name.includes('cribble') ||
    STAFF_SOUNDING.has(name) ||
    isAllowlistedAdmin(name) ||
    isHouseAccount({ twitter_username: name })
  )
}

export type HandleStatus = 'available' | 'unavailable' | 'unknown'

/** Whether a well-formed handle is free, in any casing. Reserved and taken get
 *  the same answer, so this can't be used to find out whose handles are staff. */
export async function checkHandle(supabase: SupabaseClient, handle: string): Promise<HandleStatus> {
  if (isReserved(handle)) return 'unavailable'

  // limit(1), not maybeSingle(): some GitHub and X accounts share a handle.
  const { data, error } = await supabase
    .from('users')
    .select('id')
    .ilike('twitter_username', escapeLikePattern(handle))
    .limit(1)
  if (error) {
    console.error('[Handles] Availability check failed:', error)
    return 'unknown'
  }
  return data.length > 0 ? 'unavailable' : 'available'
}

/** As many of the text's words as fit in a handle, or '' when it can't make
 *  one. Bare numbers are dropped: in school accounts they are student ids. */
function handleFrom(text: string): string {
  const folded = text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  // A letter with no plain equivalent would leave a hole ("Łukasz", "ukasz").
  if (/[^\P{L}a-z]/u.test(folded)) return ''

  let handle = ''
  for (const word of folded.split(/[^a-z0-9]+/)) {
    if (!/[a-z]/.test(word)) continue
    if (handle && handle.length + word.length > HANDLE_MAX) break
    handle += word
  }
  handle = handle.slice(0, HANDLE_MAX)
  return handle.length >= HANDLE_MIN ? handle : ''
}

/** A free handle to start the form with, or ''. Made from the name first: the
 *  address is private, and a handle isn't. */
export async function suggestHandle(
  supabase: SupabaseClient,
  profile: { name: string; email: string | null }
): Promise<string> {
  const base = handleFrom(profile.name) || handleFrom((profile.email ?? '').split(/[+@]/)[0])
  if (!base) return ''

  const stem = base.slice(0, HANDLE_MAX - 2)
  const { data, error } = await supabase
    .from('users')
    .select('twitter_username')
    .ilike('twitter_username', `${stem}%`)
  if (error) {
    console.error('[Handles] Suggestion lookup failed:', error)
    return base
  }
  const taken = new Set(data.map((row) => String(row.twitter_username).toLowerCase()))
  const numbered = Array.from({ length: 98 }, (_, i) => `${stem}${i + 2}`)
  return (
    [base, ...numbered].find((handle) => !taken.has(handle) && !isReserved(handle)) ?? ''
  )
}
