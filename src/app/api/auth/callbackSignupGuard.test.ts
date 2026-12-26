import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// ── Mock plumbing ─────────────────────────────────────────────────────────
// Both callbacks build their client at module load (GitHub through
// createServiceClient, X through supabase-js), so one recording fake backs
// both. It models only the queries the routes issue and logs every write:
// what these tests pin is which rows a callback does and doesn't create.

interface Write {
  table: string
  op: 'insert' | 'update'
  values: Record<string, unknown>
}

const { db, fakeClient } = vi.hoisted(() => {
  const db = {
    existingUser: null as Record<string, unknown> | null,
    lookupError: null as { message: string } | null,
    redeem: { data: null as number | null, error: null as { message: string } | null },
    redeemed: [] as string[],
    writes: [] as Write[]
  }

  const resultFor = (table: string, write: Write | null) => {
    if (table !== 'users') return { data: null, error: null }
    if (write?.op === 'insert') return { data: { id: 501, ...write.values }, error: null }
    if (write?.op === 'update') return { data: { ...db.existingUser, ...write.values }, error: null }
    if (db.lookupError) return { data: null, error: db.lookupError }
    return { data: db.existingUser, error: null }
  }

  const fakeClient = {
    from(table: string) {
      let write: Write | null = null
      const record = (op: Write['op']) => (values: Record<string, unknown>) => {
        write = { table, op, values }
        db.writes.push(write)
        return builder
      }
      const settle = () => Promise.resolve(resultFor(table, write))
      const builder = {
        select: () => builder,
        eq: () => builder,
        insert: record('insert'),
        update: record('update'),
        single: settle,
        maybeSingle: settle,
        then: (resolve: (value: unknown) => unknown) => settle().then(resolve)
      }
      return builder
    },
    async rpc(_name: string, args: { p_code: string }) {
      db.redeemed.push(args.p_code)
      return db.redeem
    }
  }

  return { db, fakeClient }
})

vi.mock('@/lib/supabaseServer', () => ({ createServiceClient: () => fakeClient }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => fakeClient }))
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

const PROVIDERS = [
  {
    provider: 'github',
    callback: githubCallback,
    oauthCookies: { github_oauth_state: 'state-1' },
    profile: { id: 77, login: 'ada', name: 'Ada', avatar_url: '' }
  },
  {
    provider: 'twitter',
    callback: twitterCallback,
    oauthCookies: { twitter_oauth_state: 'state-1', twitter_code_verifier: 'verifier' },
    profile: { data: { id: '77', username: 'ada', name: 'Ada' } }
  }
] as const

describe.each(PROVIDERS)('$provider callback', ({ provider, callback, oauthCookies, profile }) => {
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

  beforeEach(() => {
    db.existingUser = null
    db.lookupError = null
    db.redeem = { data: null, error: null }
    db.redeemed = []
    db.writes = []
    vi.spyOn(console, 'error').mockImplementation(() => {})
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
    db.existingUser = { id: 9, twitter_id: '77', twitter_username: 'ada', status: 'active' }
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

  it('reports a failed lookup instead of treating the user as new', async () => {
    db.lookupError = { message: 'timeout' }
    const { path } = await run(IPHONE)

    expect(path).toBe(`/login?error=${provider}_user_lookup_failed`)
    expect(db.writes).toEqual([])
  })
})
