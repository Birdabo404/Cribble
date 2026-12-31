import { NextRequest, type NextResponse } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { googleIdToken } from '@/lib/auth/__fixtures__/googleIdToken'

const { db, limiter } = await vi.hoisted(async () => {
  const { createMemoryDb } = await import('@/lib/auth/__fixtures__/memoryDb')
  return { db: createMemoryDb(), limiter: { success: true } }
})

vi.mock('@/lib/supabaseServer', () => ({ createServiceClient: () => db.client }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => db.client }))
vi.mock('next/cache', () => ({
  revalidateTag: vi.fn(),
  unstable_cache: (fn: unknown) => fn
}))
vi.mock('@/lib/houseEntitlements', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/houseEntitlements')>()
  return { ...actual, ensureHouseEntitlements: vi.fn() }
})
vi.mock('@/lib/teamTripwire', () => ({ runTeamIdentityTripwire: vi.fn() }))
vi.mock('@/lib/rateLimit', () => ({
  rateLimitConfigs: { auth: {}, api: {} },
  checkRateLimit: () => limiter,
  createRateLimitResponse: () => new Headers()
}))

import { GET as githubStart } from './github/route'
import { GET as githubCallback } from './github/callback/route'
import { GET as googleStart } from './google/route'
import { GET as googleCallback } from './google/callback/route'
import { POST as googleComplete } from './google/complete/route'
import { GET as twitterStart } from './twitter/route'
import { GET as twitterCallback } from './twitter/callback/route'
import { POST as logoutRoute } from './logout/route'
import { LAST_PROVIDER_COOKIE, LAST_PROVIDER_MAX_AGE } from '@/lib/auth/lastProvider'

const MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1'

type Provider = 'github' | 'google' | 'twitter'

const OAUTH_COOKIES: Record<Provider, Record<string, string>> = {
  github: { github_oauth_state: 'state-1' },
  twitter: { twitter_oauth_state: 'state-1', twitter_code_verifier: 'verifier' },
  google: { google_oauth_state: 'state-1', google_code_verifier: 'verifier' }
}

function makeRequest(
  path: string,
  options: {
    cookies?: Record<string, string>
    method?: string
    body?: unknown
    ua?: string
  } = {}
): NextRequest {
  return new NextRequest(`http://localhost:3000${path}`, {
    method: options.method ?? 'GET',
    ...(options.body !== undefined
      ? { body: JSON.stringify(options.body) }
      : {}),
    headers: {
      ...(options.body !== undefined ? { 'content-type': 'application/json' } : {}),
      host: 'localhost:3000',
      'user-agent': options.ua ?? MAC,
      cookie: Object.entries(options.cookies ?? {})
        .map(([name, value]) => `${name}=${value}`)
        .join('; ')
    }
  })
}

function expectLastCookie(response: NextResponse, expected: Provider | null) {
  const matches = response.cookies
    .getAll()
    .filter((cookie) => cookie.name === LAST_PROVIDER_COOKIE)
  const headerLine = response.headers.get('set-cookie') ?? ''

  if (expected === null) {
    expect(matches).toEqual([])
    expect(headerLine).not.toContain(`${LAST_PROVIDER_COOKIE}=`)
    return
  }

  expect(matches).toHaveLength(1)
  const cookie = matches[0]
  expect(cookie.value).toBe(expected)
  expect(cookie.path).toBe('/')
  expect(cookie.maxAge).toBe(LAST_PROVIDER_MAX_AGE)
  expect(cookie.maxAge).toBe(365 * 24 * 60 * 60)
  expect(cookie.sameSite).toBe('lax')
  expect(Boolean(cookie.httpOnly)).toBe(false)
  expect(Boolean(cookie.secure)).toBe(process.env.NODE_ENV === 'production')

  expect(headerLine).toContain(`${LAST_PROVIDER_COOKIE}=${expected}`)
}

function runCallback(
  provider: Provider,
  query = 'code=c&state=state-1',
  cookies: Record<string, string> = {},
  ua = MAC
): Promise<NextResponse> {
  const handlers: Record<Provider, (request: NextRequest) => Promise<NextResponse>> = {
    github: githubCallback,
    google: googleCallback,
    twitter: twitterCallback
  }
  return handlers[provider](
    makeRequest(`/api/auth/${provider}/callback?${query}`, {
      cookies: { ...OAUTH_COOKIES[provider], ...cookies },
      ua
    })
  )
}

function runComplete(
  cookies: Record<string, string>,
  body: unknown = { handle: 'maria2', name: 'Maria' }
): Promise<NextResponse> {
  return googleComplete(
    makeRequest('/api/auth/google/complete', { method: 'POST', body, cookies })
  )
}

const googleUser = (values: Record<string, unknown> = {}) => ({
  id: 7,
  twitter_id: 'google:108176814619778619437',
  twitter_username: 'maria',
  twitter_name: 'Maria S.',
  twitter_profile_image: 'https://lh3.googleusercontent.com/a/maria=s400-c',
  onboarded_at: null,
  status: 'active',
  ...values
})

const googleIdentity = {
  user_id: 7,
  provider: 'google',
  provider_user_id: '108176814619778619437',
  email: 'maria@gmail.com',
  last_login_at: '2020-01-01'
}

const twoStep = [
  {
    provider: 'github' as const,
    account: {
      id: 9,
      twitter_id: '77',
      twitter_username: 'gh-ada',
      twitter_profile_image: 'https://avatars.githubusercontent.com/u/77?v=4',
      status: 'active'
    }
  },
  {
    provider: 'twitter' as const,
    account: {
      id: 9,
      twitter_id: '77',
      twitter_username: 'x-ada',
      twitter_profile_image: 'https://pbs.twimg.com/a.jpg',
      status: 'active'
    }
  }
] as const

beforeEach(() => {
  db.reset()
  limiter.success = true
  vi.stubEnv('GOOGLE_CLIENT_ID', 'client-id')
  vi.stubEnv('GOOGLE_CLIENT_SECRET', 'secret')
  vi.stubEnv('GITHUB_CLIENT_ID', 'github-client')
  vi.stubEnv('GITHUB_CLIENT_SECRET', 'github-secret')
  vi.stubEnv('TWITTER_CLIENT_ID', 'twitter-client')
  vi.stubEnv('TWITTER_CLIENT_SECRET', 'twitter-secret')
  vi.stubEnv('ADMIN_USERNAMES', '')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const target = String(url)
      if (target.includes('github.com/login/oauth/access_token')) {
        return Response.json({ access_token: 'gh-access-token' })
      }
      if (target.includes('api.github.com/user')) {
        return Response.json({
          id: 77,
          login: 'gh-ada',
          name: 'Ada Lovelace',
          avatar_url: 'https://avatars.githubusercontent.com/u/77?v=4'
        })
      }
      if (target.includes('api.x.com/2/oauth2/token')) {
        return Response.json({ access_token: 'x-access-token' })
      }
      if (target.includes('api.x.com/2/users/me')) {
        return Response.json({
          data: {
            id: '77',
            username: 'x-ada',
            name: 'Ada X',
            profile_image_url: 'https://pbs.twimg.com/a.jpg'
          }
        })
      }
      if (target.includes('oauth2.googleapis.com/token')) {
        return Response.json({ id_token: googleIdToken() })
      }
      throw new Error(`Unexpected fetch in test: ${target}`)
    })
  )
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe('starting OAuth (merely clicking a button)', () => {
  it('does not set cribble_last_provider on any provider start route', async () => {
    for (const handler of [githubStart, twitterStart, googleStart]) {
      const response = await handler(makeRequest('/api/auth/github'))
      expectLastCookie(response, null)
    }
  })
})

describe.each(twoStep)('$provider OAuth callback cribble_last_provider cookie', (fixtures) => {
  it('sets the cookie only to the provider name on a returning user sign-in', async () => {
    db.tables.users = [{ ...fixtures.account }]
    const response = await runCallback(fixtures.provider)

    expect(response.headers.get('location')).toBe('http://localhost:3000/welcome')
    expectLastCookie(response, fixtures.provider)
  })

  it('overwrites an earlier provider cookie when a different provider signs in', async () => {
    db.tables.users = [{ ...fixtures.account }]
    const other = fixtures.provider === 'github' ? 'twitter' : 'github'
    const response = await runCallback(fixtures.provider, 'code=c&state=state-1', {
      cribble_last_provider: other
    })

    expectLastCookie(response, fixtures.provider)
  })

  it('sets the cookie when creating a brand-new account on desktop', async () => {
    const response = await runCallback(fixtures.provider)

    expect(response.headers.get('location')).toBe('http://localhost:3000/welcome')
    expectLastCookie(response, fixtures.provider)
  })

  it('marks the cookie Secure in production', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const response = await runCallback(fixtures.provider)

    expect(response.cookies.get(LAST_PROVIDER_COOKIE)).toMatchObject({
      value: fixtures.provider,
      maxAge: 365 * 24 * 60 * 60,
      path: '/',
      sameSite: 'lax',
      httpOnly: false,
      secure: true
    })
  })

  it('does NOT set the cookie on phone handoff (no account created, no session)', async () => {
    const response = await runCallback(fixtures.provider, 'code=c&state=state-1', {}, IPHONE)

    const url = new URL(response.headers.get('location') ?? '')
    expect(url.pathname).toBe('/login')
    expect(url.searchParams.get('handoff')).toBe('desktop')
    expectLastCookie(response, null)
  })

  it('does NOT set the cookie on sign-in-only intent handoff (intent=existing)', async () => {
    const response = await runCallback(
      fixtures.provider,
      'code=c&state=state-1',
      { cribble_signup_intent: 'existing' },
      MAC
    )

    const url = new URL(response.headers.get('location') ?? '')
    expect(url.pathname).toBe('/login')
    expectLastCookie(response, null)
  })

  it.each([
    ['provider error query', 'error=access_denied&state=state-1', {}],
    ['missing code', 'state=state-1', {}],
    ['mismatched state', 'code=c&state=wrong', {}]
  ])('does NOT set the cookie on %s', async (_label, query, extraCookies) => {
    db.tables.users = [{ ...fixtures.account }]
    const response = await runCallback(fixtures.provider, query, extraCookies)

    expect(new URL(response.headers.get('location') ?? '').search).toContain('error=')
    expectLastCookie(response, null)
  })

  it('does NOT set the cookie when token exchange fails', async () => {
    const fetchMock = vi.mocked(fetch)
    fetchMock.mockImplementationOnce(async () => new Response('bad grant', { status: 400 }))

    const response = await runCallback(fixtures.provider)
    expectLastCookie(response, null)
  })

  it('does NOT set the cookie when token response has no access token', async () => {
    vi.mocked(fetch).mockImplementationOnce(async () => Response.json({ error: 'bad' }))

    const response = await runCallback(fixtures.provider)
    expectLastCookie(response, null)
  })

  it('does NOT set the cookie when token endpoint throws', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error('network down'))

    const response = await runCallback(fixtures.provider)
    expect(new URL(response.headers.get('location') ?? '').pathname).toBe('/login')
    expectLastCookie(response, null)
  })

  it('does NOT set the cookie when fetching the provider profile fails', async () => {
    vi.mocked(fetch)
      .mockImplementationOnce(async () => Response.json({ access_token: 'tok' }))
      .mockImplementationOnce(async () => new Response('unauthorized', { status: 401 }))

    const response = await runCallback(fixtures.provider)
    expectLastCookie(response, null)
  })

  it('does NOT set the cookie when account lookup fails', async () => {
    for (const table of ['user_identities', 'users']) {
      db.reset()
      db.tables.users = [{ ...fixtures.account }]
      db.failReads.add(table)
      const response = await runCallback(fixtures.provider)
      expectLastCookie(response, null)
    }
  })

  it('does NOT set the cookie for a banned account', async () => {
    db.tables.users = [{ ...fixtures.account, status: 'banned' }]
    const response = await runCallback(fixtures.provider)

    expect(new URL(response.headers.get('location') ?? '').search).toContain('error=account_banned')
    expectLastCookie(response, null)
  })

  it('does NOT set the cookie when session creation fails', async () => {
    db.tables.users = [{ ...fixtures.account }]
    db.failWrites.add('user_sessions')
    const response = await runCallback(fixtures.provider)

    expect(new URL(response.headers.get('location') ?? '').search).toContain(
      'error=session_creation_failed'
    )
    expect(response.cookies.get('cribble_session')).toBeUndefined()
    expectLastCookie(response, null)
  })

  it('does NOT set the cookie when rate limited', async () => {
    limiter.success = false
    const response = await runCallback(fixtures.provider)
    expectLastCookie(response, null)
  })
})

describe('Google OAuth callback cribble_last_provider cookie', () => {
  beforeEach(() => {
    db.tables.users = [googleUser()]
    db.tables.user_identities = [{ ...googleIdentity }]
  })

  it('sets the cookie to google when an existing user signs in (welcome or dashboard)', async () => {
    const first = await runCallback('google')
    expect(new URL(first.headers.get('location') ?? '').pathname).toBe('/welcome')
    expectLastCookie(first, 'google')

    db.tables.users = [googleUser({ onboarded_at: '2026-01-01T00:00:00Z' })]
    db.tables.user_sessions = []
    const second = await runCallback('google')
    expect(new URL(second.headers.get('location') ?? '').pathname).toBe('/dashboard')
    expectLastCookie(second, 'google')
  })

  it('marks the cookie Secure in production on Google sign-in', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const response = await runCallback('google')
    expect(response.cookies.get(LAST_PROVIDER_COOKIE)).toMatchObject({
      value: 'google',
      secure: true,
      httpOnly: false,
      sameSite: 'lax',
      path: '/',
      maxAge: 365 * 24 * 60 * 60
    })
  })

  it('is NOT set at the callback when a new Google user still has to pick a handle', async () => {
    db.tables.users = []
    db.tables.user_identities = []
    const response = await runCallback('google')

    expect(new URL(response.headers.get('location') ?? '').pathname).toBe('/signup/complete')
    expect(response.cookies.get('cribble_google_pending')?.value).toBeTruthy()
    expectLastCookie(response, null)
  })

  it('is NOT set when Google sign-in fails', async () => {
    // Provider error
    expectLastCookie(await runCallback('google', 'error=access_denied&state=state-1'), null)
    expectLastCookie(await runCallback('google', 'code=c&state=wrong'), null)
    expectLastCookie(await runCallback('google', 'state=state-1'), null)

    // Token exchange rejected
    vi.mocked(fetch).mockImplementationOnce(async () => new Response('invalid_grant', { status: 400 }))
    expectLastCookie(await runCallback('google'), null)

    // Token for the wrong audience
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ id_token: googleIdToken({ aud: 'another-app' }) })
      )
    )
    expectLastCookie(await runCallback('google'), null)

    // User lookup outage
    db.failReads.add('user_identities')
    expectLastCookie(await runCallback('google'), null)

    // Rate limited
    db.failReads.clear()
    limiter.success = false
    expectLastCookie(await runCallback('google'), null)
  })

  it('is NOT set for a banned Google account or failed Google session creation', async () => {
    db.tables.users = [googleUser({ status: 'banned' })]
    expectLastCookie(await runCallback('google'), null)

    // Fresh banned check leaves cookies out; restore active for session failure check.
    db.tables.users = [googleUser()]
    db.failWrites.add('user_sessions')
    const failedSession = await runCallback('google')
    expect(new URL(failedSession.headers.get('location') ?? '').search).toContain(
      'error=session_creation_failed'
    )
    expectLastCookie(failedSession, null)
  })
})

describe('Google signup complete (/api/auth/google/complete)', () => {
  async function pendingGoogleVisitor(): Promise<Record<string, string>> {
    db.tables.users = []
    db.tables.user_identities = []
    const response = await runCallback('google')
    const pending = response.cookies.get('cribble_google_pending')?.value
    expect(pending).toBeTruthy()
    return { cribble_google_pending: pending! }
  }

  it('sets the cookie to google when a new account finishes handle signup and signs in', async () => {
    const jar = await pendingGoogleVisitor()
    const response = await runComplete(jar, { handle: 'marianew', name: 'Maria' })

    expect(response.status).toBe(200)
    expect((await response.json()).redirect).toBe('/welcome')
    expect(response.cookies.get('cribble_session')?.value).toBeTruthy()
    expectLastCookie(response, 'google')
  })

  it('sets the cookie to google on a second submit that signs into the just-made account', async () => {
    const jar = await pendingGoogleVisitor()
    await runComplete(jar, { handle: 'marianew', name: 'Maria' })
    db.tables.user_identities = []
    const again = await runComplete(jar, { handle: 'marianew', name: 'Maria' })

    expect((await again.json()).redirect).toBe('/welcome')
    expectLastCookie(again, 'google')
  })

  it('does NOT set the cookie when handle validation or session creation fails', async () => {
    const jar = await pendingGoogleVisitor()

    const badHandle = await runComplete(jar, { handle: 'a b', name: 'Maria' })
    expect(badHandle.status).toBe(400)
    expectLastCookie(badHandle, null)

    db.failWrites.add('user_sessions')
    const noSession = await runComplete(jar)
    expect((await noSession.json()).redirect).toBe('/login?error=session_creation_failed')
    expectLastCookie(noSession, null)
  })

  it('does NOT set the cookie without a valid pending signup cookie', async () => {
    expectLastCookie(await runComplete({}), null)
    expectLastCookie(await runComplete({ cribble_google_pending: 'forged-value' }), null)
  })
})

describe('Signing out keeps cribble_last_provider', () => {
  it('never deletes cribble_last_provider on logout', async () => {
    // Logout route touches user_sessions.delete only when a session cookie is present;
    // exercise both branches via a minimal stub on the mocked supabase client.
    const originalFrom = db.client.from
    vi.spyOn(db.client, 'from').mockImplementation(((table: string) => {
      if (table === 'user_sessions') {
        return {
          delete: () => ({
            eq: async () => ({ data: [], error: null })
          })
        } as never
      }
      return (originalFrom as unknown as (name: string) => unknown)(table) as never
    }) as never)

    const cookieSets: Record<string, string>[] = [
      {},
      { cribble_session: 'sess-token', cribble_last_provider: 'google' }
    ]
    for (const cookies of cookieSets) {
      const response = await logoutRoute(
        makeRequest('/api/auth/logout', { method: 'POST', cookies })
      )
      expect(response.status).toBe(200)
      expect(response.cookies.get(LAST_PROVIDER_COOKIE)).toBeUndefined()
      expect(response.headers.get('set-cookie') ?? '').not.toContain(LAST_PROVIDER_COOKIE)
    }
  })
})
