import { createHash } from 'node:crypto'
import { NextRequest, type NextResponse } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { googleIdToken } from '@/lib/auth/__fixtures__/googleIdToken'

const { db, limiter } = await vi.hoisted(async () => {
  const { createMemoryDb } = await import('@/lib/auth/__fixtures__/memoryDb')
  return { db: createMemoryDb(), limiter: { success: true } }
})

vi.mock('@/lib/supabaseServer', () => ({ createServiceClient: () => db.client }))
vi.mock('next/cache', () => ({
  revalidateTag: vi.fn(),
  unstable_cache: (fn: unknown) => fn
}))
vi.mock('@/lib/teamTripwire', () => ({ runTeamIdentityTripwire: vi.fn() }))
vi.mock('@/lib/rateLimit', () => ({
  rateLimitConfigs: { api: {} },
  checkRateLimit: () => limiter,
  createRateLimitResponse: () => new Headers()
}))

import { runTeamIdentityTripwire } from '@/lib/teamTripwire'
import { GET as callback } from './callback/route'
import { POST as complete } from './complete/route'
import { GET as checkHandle } from './handle/route'
import { GET as start } from './route'

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1'
const MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'

const SUB = '108176814619778619437'
const EMAIL = 'maria.santos@carsu.edu.ph'

/** Someone's browser: it keeps the cookies the routes give it. */
class Browser {
  jar = new Map<string, string>()

  constructor(readonly userAgent = MAC) {}

  async send(
    handler: (request: NextRequest) => Promise<NextResponse>,
    path: string,
    body?: unknown
  ): Promise<NextResponse> {
    const response = await handler(
      new NextRequest(`http://localhost:3000${path}`, {
        method: body ? 'POST' : 'GET',
        body: body ? JSON.stringify(body) : undefined,
        headers: {
          host: 'localhost:3000',
          'user-agent': this.userAgent,
          cookie: Array.from(this.jar, ([name, value]) => `${name}=${value}`).join('; ')
        }
      })
    )
    for (const { name, value } of response.cookies.getAll()) {
      if (value) this.jar.set(name, value)
      else this.jar.delete(name)
    }
    return response
  }

  /** Through Google and back, as whoever the claims describe. */
  async signIn(claims: Record<string, unknown> = {}, query = ''): Promise<NextResponse> {
    const authUrl = new URL(destination(await this.send(start, `/api/auth/google${query}`)))
    google.challenge = authUrl.searchParams.get('code_challenge')
    google.idToken = googleIdToken(claims)
    const state = authUrl.searchParams.get('state')
    return this.send(callback, `/api/auth/google/callback?code=c&state=${state}`)
  }

  async finish(body: unknown = { handle: 'maria', name: 'Maria' }) {
    const response = await this.send(complete, '/api/auth/google/complete', body)
    return { response, status: response.status, body: await response.json() }
  }
}

const google = { challenge: null as string | null, idToken: '' }

const destination = (response: NextResponse) =>
  (response.headers.get('location') ?? '').replace('http://localhost:3000', '')

const maria = (values: Record<string, unknown> = {}) => ({
  id: 7,
  twitter_id: `google:${SUB}`,
  twitter_username: 'maria',
  twitter_name: 'Maria S.',
  twitter_profile_image: 'https://lh3.googleusercontent.com/a/old=s400-c',
  onboarded_at: null,
  status: 'active',
  ...values
})
const mariasIdentity = (values: Record<string, unknown> = {}) => ({
  user_id: 7,
  provider: 'google',
  provider_user_id: SUB,
  email: 'maria@gmail.com',
  email_domain: 'gmail.com',
  is_edu: false,
  last_login_at: '2020-01-01',
  ...values
})

beforeEach(() => {
  db.reset()
  limiter.success = true
  vi.stubEnv('GOOGLE_CLIENT_ID', 'client-id')
  vi.stubEnv('GOOGLE_CLIENT_SECRET', 'secret')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, { body }: { body: URLSearchParams }) => {
      const verifier = createHash('sha256').update(body.get('code_verifier') ?? '')
      return verifier.digest('base64url') === google.challenge
        ? Response.json({ id_token: google.idToken })
        : new Response('invalid_grant', { status: 400 })
    })
  )
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.mocked(runTeamIdentityTripwire).mockClear()
})

describe('GET /api/auth/google', () => {
  it('sends the browser to Google with a state and a PKCE challenge', async () => {
    const response = await new Browser().send(start, '/api/auth/google')
    const url = new URL(destination(response))
    const state = response.cookies.get('google_oauth_state')
    const verifier = response.cookies.get('google_code_verifier')

    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: 'code',
      client_id: 'client-id',
      redirect_uri: 'http://localhost:3000/api/auth/google/callback',
      scope: 'openid email profile',
      state: state?.value,
      code_challenge: createHash('sha256').update(verifier!.value).digest('base64url'),
      code_challenge_method: 'S256',
      prompt: 'select_account'
    })
    for (const cookie of [state, verifier]) {
      expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'lax', maxAge: 600 })
    }
  })

  it('keeps the invite and the signup intent for later', async () => {
    const browser = new Browser()
    await browser.send(start, '/api/auth/google?invite=crib-ab2c-de3f&intent=tokens_only')
    expect(browser.jar.get('cribble_invite')).toBe('CRIB-AB2C-DE3F')
    expect(browser.jar.get('cribble_signup_intent')).toBe('tokens_only')

    await browser.send(start, '/api/auth/google')
    expect(browser.jar.has('cribble_invite')).toBe(false)
    expect(browser.jar.has('cribble_signup_intent')).toBe(false)
  })

  it.each(['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'])(
    'goes back to /login while %s is not set, and so does the callback',
    async (name) => {
      vi.stubEnv(name, '')
      for (const handler of [start, callback]) {
        const response = await new Browser().send(handler, '/api/auth/google?code=c&state=s')
        expect(destination(response)).toBe('/login?error=google_not_configured')
      }
    }
  )

  it('goes back to /login when rate limited, and so does the callback', async () => {
    limiter.success = false
    for (const handler of [start, callback]) {
      const response = await new Browser().send(handler, '/api/auth/google')
      expect(destination(response)).toBe('/login?error=google_rate_limited')
    }
  })
})

describe('GET /api/auth/google/callback', () => {
  describe('refuses', () => {
    const arrive = async (query: string, cookies: Record<string, string>) => {
      const browser = new Browser()
      browser.jar = new Map(Object.entries(cookies))
      return destination(await browser.send(callback, `/api/auth/google/callback?${query}`))
    }
    const cookies = { google_oauth_state: 's', google_code_verifier: 'v' }

    it.each([
      ['a declined consent screen', 'error=access_denied', cookies, 'google_oauth_denied'],
      ['a missing code', 'state=s', cookies, 'google_missing_code'],
      ['a state it did not issue', 'code=c&state=x', cookies, 'google_invalid_state'],
      ['a browser with no state', 'code=c&state=s', {}, 'google_invalid_state'],
      ['no state on either side', 'code=c', {}, 'google_invalid_state'],
      [
        'a missing verifier',
        'code=c&state=s',
        { google_oauth_state: 's' },
        'google_missing_verifier'
      ],
      ['a verifier Google rejects', 'code=c&state=s', cookies, 'google_token_failed']
    ])('%s', async (_case, query, jar, error) => {
      expect(await arrive(query, jar)).toBe(`/login?error=${error}`)
      expect(db.writes).toEqual([])
    })

    it('a token made for another app', async () => {
      const response = await new Browser().signIn({ aud: 'another-app' })
      expect(destination(response)).toBe('/login?error=google_invalid_token')
    })
  })

  describe('for someone new', () => {
    it('writes nothing and asks for a handle', async () => {
      const browser = new Browser()
      const response = await browser.signIn()

      expect(destination(response)).toBe('/signup/complete')
      expect(db.writes).toEqual([])
      expect(Array.from(browser.jar.keys())).toEqual(['cribble_google_pending'])
      expect(response.cookies.get('cribble_google_pending')).toMatchObject({
        httpOnly: true,
        sameSite: 'lax',
        maxAge: 900
      })
    })

    it('does not mistake an account with the same email or handle for theirs', async () => {
      db.tables.users = [
        maria({
          twitter_id: '77',
          twitter_username: 'mariasantos',
          twitter_profile_image: 'https://avatars.githubusercontent.com/u/77?v=4'
        })
      ]
      db.tables.user_identities = [
        mariasIdentity({ provider: 'github', provider_user_id: '77', email: EMAIL })
      ]
      const browser = new Browser()

      expect(destination(await browser.signIn())).toBe('/signup/complete')
      expect(browser.jar.has('cribble_session')).toBe(false)
      expect(db.writes).toEqual([])
    })

    it('hands a phone visitor off to a desktop, with their invite', async () => {
      const browser = new Browser(IPHONE)
      const response = await browser.signIn({}, '?invite=CRIB-AB2C-DE3F')

      expect(destination(response)).toBe('/login?handoff=desktop&invite=CRIB-AB2C-DE3F')
      expect(browser.jar.size).toBe(0)
      expect(db.redeemed).toEqual([])
    })

    it('hands a sign-in-only visitor off even when the device looks like a desktop', async () => {
      const response = await new Browser().signIn({}, '?intent=existing')
      expect(destination(response)).toBe('/login?handoff=desktop')
    })

    it('lets a phone through for tokens only, and keeps that for the form', async () => {
      const browser = new Browser(IPHONE)
      const response = await browser.signIn({}, '?intent=tokens_only&invite=CRIB-AB2C-DE3F')

      expect(destination(response)).toBe('/signup/complete')
      expect(response.cookies.get('cribble_signup_intent')).toMatchObject({
        value: 'tokens_only',
        maxAge: 900
      })
      expect(response.cookies.get('cribble_invite')).toMatchObject({
        value: 'CRIB-AB2C-DE3F',
        maxAge: 900
      })
    })

    it.each(['user_identities', 'users'])(
      'does not take a failed %s lookup for a new user',
      async (table) => {
        db.failReads.add(table)
        const browser = new Browser()

        expect(destination(await browser.signIn())).toBe('/login?error=google_user_lookup_failed')
        expect(browser.jar.has('cribble_google_pending')).toBe(false)
      }
    )
  })

  describe('for someone with an account', () => {
    beforeEach(() => {
      db.tables.users = [maria()]
      db.tables.user_identities = [mariasIdentity()]
    })

    it('signs them in and takes them where they left off', async () => {
      const browser = new Browser()

      expect(destination(await browser.signIn())).toBe('/welcome')
      expect(db.tables.user_sessions).toMatchObject([
        { user_id: 7, session_token: browser.jar.get('cribble_session') }
      ])
      expect(Array.from(browser.jar.keys())).toEqual(['cribble_session', 'cribble_last_provider'])
      expect(browser.jar.get('cribble_last_provider')).toBe('google')

      db.tables.users[0].onboarded_at = '2026-01-01T00:00:00'
      expect(destination(await new Browser().signIn())).toBe('/dashboard')
      expect(db.tables.users).toHaveLength(1)
    })

    it('signs them in on a phone', async () => {
      const browser = new Browser(IPHONE)
      expect(destination(await browser.signIn())).toBe('/welcome')
      expect(browser.jar.has('cribble_session')).toBe(true)
    })

    it('gives the session cookie the same shape as the other providers', async () => {
      const response = await new Browser().signIn()
      expect(response.cookies.get('cribble_session')).toMatchObject({
        httpOnly: true,
        sameSite: 'lax',
        maxAge: 30 * 24 * 60 * 60
      })
    })

    it('refreshes the email and the school', async () => {
      await new Browser().signIn()

      expect(db.tables.user_identities).toHaveLength(1)
      expect(db.tables.user_identities[0]).toMatchObject({
        email: EMAIL,
        email_verified: true,
        email_domain: 'carsu.edu.ph',
        hosted_domain: 'carsu.edu.ph',
        is_edu: true
      })
      expect(db.tables.user_identities[0].last_login_at).not.toBe('2020-01-01')
    })

    it('forgets the school once Google stops vouching for the address', async () => {
      db.tables.user_identities = [mariasIdentity({ email: EMAIL, is_edu: true })]
      await new Browser().signIn({ email_verified: false })

      expect(db.tables.user_identities[0]).toMatchObject({
        email: null,
        email_verified: false,
        email_domain: null,
        is_edu: false
      })
    })

    it('updates their photo but not the handle and name they chose', async () => {
      await new Browser().signIn({ name: 'Someone Else' })
      const photo = 'https://lh3.googleusercontent.com/a/maria=s400-c'

      expect(db.tables.users[0]).toMatchObject({
        twitter_username: 'maria',
        twitter_name: 'Maria S.',
        twitter_profile_image: photo
      })
      expect(runTeamIdentityTripwire).toHaveBeenCalledWith(
        db.client,
        expect.objectContaining({ id: 7, twitter_profile_image: maria().twitter_profile_image }),
        { username: 'maria', name: 'Maria S.', avatar: photo }
      )
    })

    it('keeps the photo when Google sends none', async () => {
      await new Browser().signIn({ picture: undefined })
      expect(db.tables.users[0].twitter_profile_image).toBe(maria().twitter_profile_image)
      expect(runTeamIdentityTripwire).not.toHaveBeenCalled()
    })

    it('keeps the photo of an account made with another provider', async () => {
      const avatar = 'https://avatars.githubusercontent.com/u/77?v=4'
      db.tables.users = [maria({ twitter_id: '77', twitter_profile_image: avatar })]

      expect(destination(await new Browser().signIn())).toBe('/welcome')
      expect(db.tables.users).toMatchObject([{ twitter_id: '77', twitter_profile_image: avatar }])
    })

    it('finds the account when its identity row was never written', async () => {
      db.tables.user_identities = []

      expect(destination(await new Browser().signIn())).toBe('/welcome')
      expect(db.tables.users).toHaveLength(1)
      expect(db.tables.user_identities).toMatchObject([
        { user_id: 7, provider: 'google', provider_user_id: SUB }
      ])
    })

    it('stops a banned account', async () => {
      db.tables.users = [maria({ status: 'banned' })]
      const browser = new Browser()

      expect(destination(await browser.signIn())).toBe('/login?error=account_banned')
      expect(db.writes).toEqual([])
      expect(browser.jar.has('cribble_session')).toBe(false)
    })

    it('does not pretend to be signed in when the session was not saved', async () => {
      db.failWrites.add('user_sessions')
      const browser = new Browser()

      expect(destination(await browser.signIn())).toBe('/login?error=session_creation_failed')
      expect(browser.jar.has('cribble_session')).toBe(false)
    })
  })
})

describe('POST /api/auth/google/complete', () => {
  it('creates the account, its identity and a session', async () => {
    const browser = new Browser()
    await browser.signIn()
    const { status, body } = await browser.finish({ handle: ' Maria_S ', name: ' Maria  Santos ' })

    expect({ status, body }).toEqual({ status: 200, body: { redirect: '/welcome' } })
    expect(db.tables.users).toHaveLength(1)
    expect(db.tables.users[0]).toMatchObject({
      id: 501,
      twitter_id: `google:${SUB}`,
      twitter_access_token: '',
      twitter_username: 'Maria_S',
      twitter_name: 'Maria Santos',
      twitter_profile_image: 'https://lh3.googleusercontent.com/a/maria=s400-c',
      metadata: {}
    })
    expect(db.tables.user_identities).toHaveLength(1)
    expect(db.tables.user_identities[0]).toMatchObject({
      user_id: 501,
      provider: 'google',
      provider_user_id: SUB,
      email: EMAIL,
      email_verified: true,
      email_domain: 'carsu.edu.ph',
      hosted_domain: 'carsu.edu.ph',
      is_edu: true
    })
    expect(db.tables.user_sessions).toMatchObject([
      { user_id: 501, session_token: browser.jar.get('cribble_session') }
    ])
    expect(Array.from(browser.jar.keys())).toEqual(['cribble_session', 'cribble_last_provider'])
    expect(browser.jar.get('cribble_last_provider')).toBe('google')
  })

  it('can never land on the GitHub or X account with the same number', async () => {
    const theirs = maria({ id: 3, twitter_id: SUB, twitter_username: 'grace' })
    db.tables.users = [theirs]
    const browser = new Browser()
    await browser.signIn()
    await browser.finish()

    expect(db.tables.users).toHaveLength(2)
    expect(db.tables.users[0]).toEqual(theirs)
    expect(db.tables.users[1]).toMatchObject({ twitter_id: `google:${SUB}` })
    expect(db.tables.user_sessions).toMatchObject([{ user_id: 501 }])
  })

  it('goes by the handle when there is no name', async () => {
    const browser = new Browser()
    await browser.signIn()
    await browser.finish({ handle: 'maria', name: ' \u0000 ' })
    expect(db.tables.users[0].twitter_name).toBe('maria')
  })

  it('refuses a handle another account has, in any casing', async () => {
    db.tables.users = [maria({ id: 3, twitter_id: '77', twitter_username: 'Maria' })]
    const browser = new Browser()
    await browser.signIn()
    const { status, body } = await browser.finish({ handle: 'mARIA', name: 'Maria' })

    expect(status).toBe(409)
    expect(body).toEqual({ error: "That handle isn't available. Try another.", field: 'handle' })
    expect(db.writes).toEqual([])

    expect((await browser.finish({ handle: 'maria2', name: 'Maria' })).status).toBe(200)
  })

  it('refuses the slower of two people after one handle, and returns the invite', async () => {
    db.redeem = { data: 12, error: null }
    db.tables.invite_codes = [{ id: 12, use_count: 1 }]
    db.beforeUserInsert = () => {
      db.tables.users.push(maria({ id: 90, twitter_id: 'google:5', twitter_username: 'MARIA' }))
    }
    const browser = new Browser()
    await browser.signIn({}, '?invite=CRIB-AB2C-DE3F')
    const { status, body } = await browser.finish()

    expect(status).toBe(409)
    expect(body.field).toBe('handle')
    expect(db.tables.users).toHaveLength(1)
    expect(db.tables.invite_codes[0].use_count).toBe(0)
    expect(browser.jar.has('cribble_google_pending')).toBe(true)
    expect(browser.jar.has('cribble_invite')).toBe(true)
  })

  it('makes one account however often the form is sent', async () => {
    const browser = new Browser()
    await browser.signIn()
    const otherTab = new Browser()
    otherTab.jar = new Map(browser.jar)

    db.beforeUserInsert = () => {
      db.tables.users.push(maria({ id: 90 }))
    }
    expect((await browser.finish()).body).toEqual({ redirect: '/welcome' })
    expect((await otherTab.finish({ handle: 'another', name: '' })).body).toEqual({
      redirect: '/welcome'
    })
    expect(db.tables.users).toHaveLength(1)
    expect(db.tables.user_sessions).toMatchObject([{ user_id: 90 }, { user_id: 90 }])
  })

  it('redeems and logs the invite', async () => {
    db.redeem = { data: 12, error: null }
    const browser = new Browser()
    await browser.signIn({}, '?invite=CRIB-AB2C-DE3F')
    await browser.finish()

    expect(db.redeemed).toEqual(['CRIB-AB2C-DE3F'])
    expect(db.tables.invite_redemptions).toMatchObject([{ invite_code_id: 12, user_id: 501 }])
  })

  it('keeps a phone signup to agent tokens', async () => {
    const browser = new Browser(IPHONE)
    await browser.signIn({}, '?intent=tokens_only')
    await browser.finish()
    expect(db.tables.users[0].metadata).toEqual({ count_mode: 'tokens' })
  })

  it('hands off a phone that got here without asking for tokens only', async () => {
    const desktop = new Browser()
    await desktop.signIn({}, '?invite=CRIB-AB2C-DE3F')
    const phone = new Browser(IPHONE)
    phone.jar = new Map(desktop.jar)
    const { body } = await phone.finish()

    expect(new URL(body.redirect).search).toBe('?handoff=desktop&invite=CRIB-AB2C-DE3F')
    expect(db.writes).toEqual([])
    expect(db.redeemed).toEqual([])
    expect(phone.jar.size).toBe(0)
  })

  it.each([
    ['is missing', undefined],
    ['is made up', Buffer.from(JSON.stringify({ sub: SUB })).toString('base64url')]
  ])('creates nothing when the pending cookie %s', async (_case, cookie) => {
    const browser = new Browser()
    if (cookie) browser.jar.set('cribble_google_pending', cookie)

    expect((await browser.finish()).body).toEqual({ redirect: '/login?error=google_signup_expired' })
    expect(db.writes).toEqual([])
    expect(browser.jar.size).toBe(0)
  })

  it.each([
    ['a handle that breaks the rules', { handle: 'a b', name: '' }, 400, 'handle'],
    ['a reserved handle', { handle: 'cribble', name: '' }, 409, 'handle'],
    ['a body without a handle', { name: 'Maria' }, 400, undefined],
    ['a body that is not an object', 'maria', 400, undefined]
  ])('refuses %s', async (_case, body, status, field) => {
    const browser = new Browser()
    await browser.signIn()
    const result = await browser.finish(body)

    expect(result.status).toBe(status)
    expect(result.body.field).toBe(field)
    expect(db.writes).toEqual([])
    expect(browser.jar.has('cribble_google_pending')).toBe(true)
  })

  it.each(['user_identities', 'users'])('creates nothing when %s cannot be read', async (table) => {
    const browser = new Browser()
    await browser.signIn()
    db.failReads.add(table)

    expect((await browser.finish()).status).toBe(503)
    expect(db.writes).toEqual([])
  })

  it('stops an account banned while the form was open', async () => {
    const browser = new Browser()
    await browser.signIn()
    db.tables.users = [maria({ status: 'banned' })]

    expect((await browser.finish()).body).toEqual({ redirect: '/login?error=account_banned' })
    expect(browser.jar.has('cribble_session')).toBe(false)
  })

  it('answers a rate-limited submit with something to show', async () => {
    const browser = new Browser()
    await browser.signIn()
    limiter.success = false
    const { status, body } = await browser.finish()

    expect(status).toBe(429)
    expect(body.error).toBeTruthy()
  })
})

describe('GET /api/auth/google/handle', () => {
  const check = async (browser: Browser, handle: string) => {
    const response = await browser.send(
      checkHandle,
      `/api/auth/google/handle?handle=${encodeURIComponent(handle)}`
    )
    return { status: response.status, body: await response.json() }
  }

  it('says whether a handle is free', async () => {
    db.tables.users = [maria({ id: 3, twitter_id: '77', twitter_username: 'Maria' })]
    const browser = new Browser()
    await browser.signIn()

    expect(await check(browser, 'maria')).toEqual({ status: 200, body: { available: false } })
    expect(await check(browser, 'cribble')).toEqual({ status: 200, body: { available: false } })
    expect(await check(browser, 'maria2')).toEqual({ status: 200, body: { available: true } })
  })

  it('answers nobody but someone signing up', async () => {
    expect((await check(new Browser(), 'maria')).status).toBe(401)
  })

  it('tells a failed check apart from a taken handle', async () => {
    const browser = new Browser()
    await browser.signIn()
    expect((await check(browser, 'a b')).status).toBe(400)
    db.failReads.add('users')
    expect((await check(browser, 'maria')).status).toBe(503)
    limiter.success = false
    expect((await check(browser, 'maria')).status).toBe(429)
  })
})
