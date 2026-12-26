import type { SupabaseClient } from '@supabase/supabase-js'
import type { VerifiedEmail } from '@/lib/auth/eduDomains'
import { logger } from '@/lib/logger'

// Which Cribble account a provider login belongs to.
//
// GitHub and X number their accounts from overlapping ranges, and
// users.twitter_id holds either id with nothing saying whose it is. Matching
// on that column alone let a login on one provider open an account made on
// the other (#82). user_identities keys every sign-in by provider too.
// Accounts it has no row for are still found through twitter_id, but only
// when their avatar shows they came from the provider now asking.

export type IdentityProvider = 'github' | 'x' | 'google'

/** The users columns the sign-in routes read. */
export interface AccountRow {
  id: number
  twitter_id: string
  twitter_username: string | null
  twitter_name: string | null
  twitter_profile_image: string | null
  subscription_tier?: string | null
  team_review_status?: string | null
  onboarded_at?: string | null
  status?: string | null
}

export type AccountLookup =
  | { status: 'found'; user: AccountRow }
  | { status: 'none' }
  /** The id belongs to an account from another provider. Never sign in to
   *  it, and never create a second one: twitter_id is unique. */
  | { status: 'conflict' }
  /** The database didn't answer. Not evidence that there is no account. */
  | { status: 'failed' }

const AVATAR_DOMAINS: Record<IdentityProvider, string> = {
  github: 'githubusercontent.com',
  x: 'twimg.com',
  google: 'googleusercontent.com'
}

/** The provider whose servers an avatar comes from, or null. */
export function providerFromAvatar(avatar: string | null | undefined): IdentityProvider | null {
  let host: string
  try {
    host = new URL(avatar ?? '').hostname
  } catch {
    return null
  }
  const providers = Object.keys(AVATAR_DOMAINS) as IdentityProvider[]
  return (
    providers.find((provider) => {
      const domain = AVATAR_DOMAINS[provider]
      return host === domain || host.endsWith(`.${domain}`)
    }) ?? null
  )
}

const GOOGLE_PREFIX = 'google:'

/** users.twitter_id for an identity. GitHub and X ids stay raw, the way every
 *  existing row has them; Google's are namespaced so they can meet neither. */
export function accountIdFor(provider: IdentityProvider, providerUserId: string): string {
  return provider === 'google' ? `${GOOGLE_PREFIX}${providerUserId}` : providerUserId
}

/** Whether an account was made with Google. Its owner typed the handle
 *  themselves, so unlike a GitHub login or X handle it proves nothing. */
export function isGoogleAccount(twitterId: string | null | undefined): boolean {
  return twitterId?.startsWith(GOOGLE_PREFIX) ?? false
}

export async function findAccount(
  supabase: SupabaseClient,
  provider: IdentityProvider,
  providerUserId: string
): Promise<AccountLookup> {
  const { data: identity, error: identityError } = await supabase
    .from('user_identities')
    .select('user_id')
    .eq('provider', provider)
    .eq('provider_user_id', providerUserId)
    .maybeSingle()
  if (identityError) {
    console.error(`[Identities] ${provider} identity lookup failed:`, identityError)
    return { status: 'failed' }
  }

  const [column, value] = identity
    ? ['id', identity.user_id]
    : ['twitter_id', accountIdFor(provider, providerUserId)]
  const { data: user, error: userError } = await supabase
    .from('users')
    .select('*')
    .eq(column, value)
    .maybeSingle()
  if (userError) {
    console.error(`[Identities] ${provider} account lookup failed:`, userError)
    return { status: 'failed' }
  }

  if (identity) {
    // Identities go when their account does, so a missing one was deleted
    // between the two reads.
    return user ? { status: 'found', user } : { status: 'failed' }
  }
  if (!user) return { status: 'none' }

  const accountProvider = providerFromAvatar(user.twitter_profile_image)
  if (provider !== 'google' && accountProvider !== provider) {
    logger.warn('Sign-in refused: this provider id is on another account', {
      event: 'auth.identity_conflict',
      provider,
      providerUserId,
      accountUserId: user.id,
      accountProvider: accountProvider ?? 'unknown'
    })
    return { status: 'conflict' }
  }
  return { status: 'found', user }
}

/**
 * Write the identity behind a completed sign-in. Logs instead of throwing:
 * the account is already resolved, and the next sign-in finds it through
 * twitter_id and writes the row again.
 */
export async function recordIdentity(
  supabase: SupabaseClient,
  identity: {
    userId: number
    provider: IdentityProvider
    providerUserId: string
    email?: VerifiedEmail
  }
): Promise<void> {
  const { error } = await supabase.from('user_identities').upsert(
    {
      user_id: identity.userId,
      provider: identity.provider,
      provider_user_id: identity.providerUserId,
      last_login_at: new Date().toISOString(),
      ...identity.email
    },
    { onConflict: 'provider,provider_user_id' }
  )
  if (error) {
    console.error(`[Identities] Failed to record a ${identity.provider} identity:`, error)
  }
}

/** The identity each account last signed in with. An account without one is
 *  left out, and so is everyone when the read fails. */
export async function latestIdentities(
  supabase: SupabaseClient,
  userIds: number[]
): Promise<Map<number, { provider: IdentityProvider; providerUserId: string }>> {
  const latest = new Map<number, { provider: IdentityProvider; providerUserId: string }>()
  if (userIds.length === 0) return latest

  const { data, error } = await supabase
    .from('user_identities')
    .select('user_id, provider, provider_user_id')
    .in('user_id', userIds)
    .order('last_login_at', { ascending: false })
  if (error) {
    console.error('[Identities] Identity list failed:', error)
    return latest
  }
  for (const row of data ?? []) {
    const userId = Number(row.user_id)
    if (!latest.has(userId)) {
      latest.set(userId, { provider: row.provider, providerUserId: row.provider_user_id })
    }
  }
  return latest
}
