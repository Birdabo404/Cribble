import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Both callbacks build their client at module load (GitHub through
// createServiceClient, X through supabase-js), so one in-memory database
// backs both. What these tests pin is which rows a callback leaves behind.
const { db } = await vi.hoisted(async () => {
  const { createMemoryDb } = await import('@/lib/auth/__fixtures__/memoryDb')
  return { db: createMemoryDb() }
})

vi.mock('@/lib/supabaseServer', () => ({ createServiceClient: () => db.client }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => db.client }))
vi.mock('next/cache', () => ({
  revalidateTag: vi.fn(),
  unstable_cache: (fn: unknown) => fn
}))
vi.mock('@/lib/houseEntitlements', () => ({ ensureHouseEntitlements: vi.fn() }))
vi.mock('@/lib/teamTripwire', () => ({ runTeamIdentityTripwire: vi.fn() }))
vi.mock('@/lib/rateLimit', () => ({
  rateLimitConfigs: { auth: { windowMs: 60_000, maxRequests: 100 } },
  checkRateLimit: () => ({ success: true })
}))

import { GET as githubCallback } from './github/callback/route'
import { GET as twitterCallback } from './twitter/callback/route'

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1'
const MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'

const GITHUB_AVATAR = 'https://avatars.githubusercontent.com/u/77?v=4'
const X_AVATAR = 'https://pbs.twimg.com/profile_images/1/a_normal.jpg'

// Both sign in as id 77: the providers number accounts from the same range.
const PROVIDERS = [
  {
    provider: 'github',
    identity: 'github',
    callback: githubCallback,
    oauthCookies: { github_oauth_state: 'state-1' },
    profile: { id: 77, login: 'ada', name: 'Ada', avatar_url: GITHUB_AVATAR },
    avatar: GITHUB_AVATAR,
    otherAvatar: X_AVATAR
  },
  {
    provider: 'twitter',
    identity: 'x',
    callback: twitterCallback,
    oauthCookies: { twitter_oauth_state: 'state-1', twitter_code_verifier: 'verifier' },
    profile: { data: { id: '77', username: 'ada', name: 'Ada', profile_image_url: X_AVATAR } },
    avatar: X_AVATAR,
    otherAvatar: GITHUB_AVATAR
  }
] as const

describe.each(PROVIDERS)('$provider callback', (setup) => {
  const { provider, identity, callback, oauthCookies, profile, avatar, otherAvatar } = setup
  const run = async (ua: string, cookies: Record<string, string> = {}) => {
    const jar = { ...oauthCookies, ...cookies }
    const response = await callback(
      new NextRequest(`http://localhost:3000/api/auth/${provider}/callback?code=c&state=state-1`, {
        headers: {
          host: 'localhost:3000',
          'user-agent': ua,
          cookie: Object.entries(jar)
            .map(([name, value]) => `${name}=${value}`)
            .join('; ')
        }
      })
    )
    const location = new URL(response.headers.get('location') ?? '')
    return { response, path: `${location.pathname}${location.search}` }
  }
  const inserts = (table: string) =>
    db.writes.filter((write) => write.table === table && write.op === 'insert')

  const account = (values: Record<string, unknown> = {}) => ({
    id: 9,
    twitter_id: '77',
    twitter_username: 'old-handle',
    twitter_profile_image: avatar,
    status: 'active',
    ...values
  })

  beforeEach(() => {
    db.reset()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        Response.json(url.includes('token') ? { access_token: 'token' } : profile)
      )
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('signs an existing user in on a phone', async () => {
    db.tables.users = [account()]
    const { response, path } = await run(IPHONE, { cribble_signup_intent: 'existing' })

    expect(path).toBe('/welcome')
    expect(response.cookies.get('cribble_session')?.value).toBeTruthy()
    expect(inserts('users')).toEqual([])
    expect(inserts('user_sessions')).toHaveLength(1)
  })

  it('sends a new phone visitor back to /login without writing anything', async () => {
    const { response, path } = await run(IPHONE)

    expect(path).toBe('/login?handoff=desktop')
    expect(db.writes).toEqual([])
    expect(response.cookies.get('cribble_session')).toBeUndefined()
  })

  it('carries the invite through the handoff without spending it', async () => {
    const { response, path } = await run(IPHONE, { cribble_invite: 'CRIB-AB2C-DE3F' })

    expect(path).toBe('/login?handoff=desktop&invite=CRIB-AB2C-DE3F')
    expect(db.redeemed).toEqual([])
    expect(db.writes).toEqual([])
    expect(response.cookies.get('cribble_invite')?.value).toBe('')
  })

  it('creates a tokens-only account from a phone', async () => {
    const { response, path } = await run(IPHONE, { cribble_signup_intent: 'tokens_only' })

    expect(path).toBe('/welcome')
    expect(inserts('users')).toHaveLength(1)
    expect(inserts('users')[0].values).toMatchObject({
      twitter_id: '77',
      metadata: { count_mode: 'tokens' }
    })
    expect(inserts('user_sessions')).toHaveLength(1)
    expect(response.cookies.get('cribble_signup_intent')?.value).toBe('')
  })

  it('creates a normal account on a desktop', async () => {
    const { path } = await run(MAC)

    expect(path).toBe('/welcome')
    expect(inserts('users')[0].values).toMatchObject({ twitter_id: '77', metadata: {} })
  })

  it('redeems and logs a good invite', async () => {
    db.redeem = { data: 12, error: null }
    const { path } = await run(MAC, { cribble_invite: 'CRIB-AB2C-DE3F' })

    expect(path).toBe('/welcome')
    expect(db.redeemed).toEqual(['CRIB-AB2C-DE3F'])
    expect(inserts('invite_redemptions')[0].values).toEqual({ invite_code_id: 12, user_id: 501 })
  })

  it.each([
    ['is invalid or used up', { data: null, error: null }],
    ['cannot be checked', { data: null, error: { message: 'boom' } }]
  ])('still creates the account when the invite %s', async (_case, redeem) => {
    db.redeem = redeem
    const { response, path } = await run(MAC, { cribble_invite: 'CRIB-DEAD-CODE' })

    expect(path).toBe('/welcome')
    expect(inserts('users')).toHaveLength(1)
    expect(inserts('invite_redemptions')).toEqual([])
    expect(response.cookies.get('cribble_invite')?.value).toBe('')
  })

  it.each(['user_identities', 'users'])(
    'reports a failed %s lookup instead of treating the user as new',
    async (table) => {
      db.failReads.add(table)
      const { response, path } = await run(MAC)

      expect(path).toBe(`/login?error=${provider}_user_lookup_failed`)
      expect(db.writes).toEqual([])
      expect(response.cookies.get('cribble_session')).toBeUndefined()
    }
  )

  it('records the identity behind a new account, whose twitter_id stays raw', async () => {
    await run(MAC)

    expect(db.tables.users).toHaveLength(1)
    expect(db.tables.users[0]).toMatchObject({ id: 501, twitter_id: '77' })
    expect(db.tables.user_identities).toHaveLength(1)
    expect(db.tables.user_identities[0]).toMatchObject({
      user_id: 501,
      provider: identity,
      provider_user_id: '77'
    })
  })

  it('gives an account from before user_identities its row on the next login', async () => {
    db.tables.users = [account()]
    const { path } = await run(MAC)

    expect(path).toBe('/welcome')
    expect(db.tables.users).toHaveLength(1)
    expect(db.tables.users[0]).toMatchObject({ id: 9, twitter_id: '77', twitter_username: 'ada' })
    expect(db.tables.user_identities).toMatchObject([
      { user_id: 9, provider: identity, provider_user_id: '77' }
    ])
  })

  it('goes by the identity, not by whoever holds the id in twitter_id', async () => {
    db.tables.users = [
      account({ id: 9, twitter_id: '5' }),
      account({ id: 10, twitter_username: 'bystander', twitter_profile_image: otherAvatar })
    ]
    db.tables.user_identities = [
      { user_id: 9, provider: identity, provider_user_id: '77', last_login_at: '2020-01-01' }
    ]
    const { path } = await run(MAC)

    expect(path).toBe('/welcome')
    expect(db.tables.users).toMatchObject([
      { id: 9, twitter_username: 'ada' },
      { id: 10, twitter_username: 'bystander', twitter_profile_image: otherAvatar }
    ])
    expect(db.tables.user_sessions).toMatchObject([{ user_id: 9 }])
    expect(db.tables.user_identities).toHaveLength(1)
    expect(db.tables.user_identities[0].last_login_at).not.toBe('2020-01-01')
  })

  it('refuses to open an account the other provider made under the same id', async () => {
    const theirs = account({ twitter_username: 'grace', twitter_profile_image: otherAvatar })
    db.tables.users = [theirs]
    const { response, path } = await run(MAC)

    expect(path).toBe(`/login?error=${provider}_account_conflict`)
    expect(db.tables.users).toEqual([theirs])
    expect(db.writes).toEqual([])
    expect(response.cookies.get('cribble_session')).toBeUndefined()
    expect(console.warn).toHaveBeenCalledOnce()
  })

  it('writes nothing for a banned account', async () => {
    db.tables.users = [account({ status: 'banned' })]
    const { path } = await run(MAC)

    expect(path).toBe('/login?error=account_banned')
    expect(db.writes).toEqual([])
  })

  it('still signs in when the identity cannot be written', async () => {
    db.tables.users = [account()]
    db.failWrites.add('user_identities')
    const { response, path } = await run(MAC)

    expect(path).toBe('/welcome')
    expect(response.cookies.get('cribble_session')?.value).toBeTruthy()
  })
})
