import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryDb } from './__fixtures__/memoryDb'
import {
  accountIdFor,
  findAccount,
  latestIdentities,
  providerFromAvatar,
  recordIdentity
} from './identities'

const GITHUB_AVATAR = 'https://avatars.githubusercontent.com/u/77?v=4'
const X_AVATAR = 'https://pbs.twimg.com/profile_images/1/a_normal.jpg'

const db = createMemoryDb()

beforeEach(() => {
  db.reset()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

const account = (values: Record<string, unknown>) => ({
  id: 9,
  twitter_id: '77',
  twitter_username: 'ada',
  twitter_profile_image: GITHUB_AVATAR,
  ...values
})

describe('providerFromAvatar', () => {
  it.each([
    [GITHUB_AVATAR, 'github'],
    ['https://Avatars.GitHubUserContent.com/u/77', 'github'],
    [X_AVATAR, 'x'],
    ['https://abs.twimg.com/sticky/default_profile_images/default_profile_normal.png', 'x'],
    ['https://lh3.googleusercontent.com/a/abc=s96-c', 'google'],
    ['https://evilgithubusercontent.com/u/77', null],
    ['https://avatars.githubusercontent.com.evil.test/u/77', null],
    ['https://evil.test/pbs.twimg.com/a.jpg', null],
    ['https://twimg.com@evil.test/a.jpg', null],
    ['not a url', null],
    ['', null],
    [null, null]
  ])('reads %s as %s', (avatar, provider) => {
    expect(providerFromAvatar(avatar)).toBe(provider)
  })
})

describe('findAccount', () => {
  it('opens the account an identity points at', async () => {
    db.tables.users = [account({ id: 9 }), account({ id: 10, twitter_id: '5' })]
    db.tables.user_identities = [{ user_id: 10, provider: 'github', provider_user_id: '77' }]

    expect(await findAccount(db.client, 'github', '77')).toMatchObject({
      status: 'found',
      user: { id: 10 }
    })
  })

  it('does not read one provider’s identity as another’s', async () => {
    db.tables.users = [account({ id: 9, twitter_id: '5' })]
    db.tables.user_identities = [{ user_id: 9, provider: 'github', provider_user_id: '77' }]

    expect(await findAccount(db.client, 'x', '77')).toEqual({ status: 'none' })
  })

  it.each([
    ['github', GITHUB_AVATAR],
    ['x', X_AVATAR]
  ] as const)('falls back to twitter_id for a %s account with no identity', async (provider, avatar) => {
    db.tables.users = [account({ twitter_profile_image: avatar })]

    expect(await findAccount(db.client, provider, '77')).toMatchObject({
      status: 'found',
      user: { id: 9 }
    })
  })

  it.each([
    ['github', X_AVATAR, 'x'],
    ['x', GITHUB_AVATAR, 'github'],
    ['github', 'https://githubusercontent.com.evil.test/u/77', 'unknown'],
    ['x', '', 'unknown'],
    ['x', null, 'unknown']
  ] as const)(
    'refuses a %s login whose id is on an account with avatar %s',
    async (provider, avatar, accountProvider) => {
      db.tables.users = [account({ twitter_profile_image: avatar })]

      expect(await findAccount(db.client, provider, '77')).toEqual({ status: 'conflict' })
      expect(db.writes).toEqual([])

      const [line] = vi.mocked(console.warn).mock.calls[0]
      expect(JSON.parse(line)).toMatchObject({
        level: 'WARN',
        context: {
          event: 'auth.identity_conflict',
          provider,
          providerUserId: '77',
          accountUserId: 9,
          accountProvider
        }
      })
    }
  )

  it('finds a Google account by its namespaced id, whatever its avatar', async () => {
    db.tables.users = [account({ twitter_id: 'google:77', twitter_profile_image: '' })]

    expect(await findAccount(db.client, 'google', '77')).toMatchObject({ status: 'found' })
  })

  it('never matches a Google id against a GitHub or X account', async () => {
    db.tables.users = [account({ twitter_id: '77' })]

    expect(await findAccount(db.client, 'google', '77')).toEqual({ status: 'none' })
  })

  it('reports an id nobody has', async () => {
    expect(await findAccount(db.client, 'github', '77')).toEqual({ status: 'none' })
  })

  it.each(['user_identities', 'users'])(
    'reports an unanswered %s read as a failure, not as a new user',
    async (table) => {
      db.failReads.add(table)

      expect(await findAccount(db.client, 'github', '77')).toEqual({ status: 'failed' })
    }
  )

  it('does not fall back past an identity whose account is gone', async () => {
    db.tables.users = [account({ id: 9 })]
    db.tables.user_identities = [{ user_id: 404, provider: 'github', provider_user_id: '77' }]

    expect(await findAccount(db.client, 'github', '77')).toEqual({ status: 'failed' })
  })
})

describe('recordIdentity', () => {
  it('adds the identity on a first login and moves last_login_at on the next', async () => {
    const identity = { userId: 9, provider: 'github', providerUserId: '77' } as const
    await recordIdentity(db.client, identity)
    db.tables.user_identities[0].last_login_at = '2020-01-01T00:00:00.000Z'
    await recordIdentity(db.client, identity)

    expect(db.tables.user_identities).toHaveLength(1)
    expect(db.tables.user_identities[0]).toMatchObject({
      user_id: 9,
      provider: 'github',
      provider_user_id: '77'
    })
    expect(db.tables.user_identities[0].last_login_at).not.toBe('2020-01-01T00:00:00.000Z')
  })

  it('leaves email columns alone for providers that give none', async () => {
    await recordIdentity(db.client, { userId: 9, provider: 'x', providerUserId: '77' })

    expect(Object.keys(db.writes[0].values).sort()).toEqual([
      'last_login_at',
      'provider',
      'provider_user_id',
      'user_id'
    ])
  })

  it('does not throw when the write fails', async () => {
    db.failWrites.add('user_identities')

    await expect(
      recordIdentity(db.client, { userId: 9, provider: 'x', providerUserId: '77' })
    ).resolves.toBeUndefined()
    expect(console.error).toHaveBeenCalled()
  })
})

describe('latestIdentities', () => {
  it('returns the identity each account used last', async () => {
    db.tables.user_identities = [
      { user_id: 9, provider: 'github', provider_user_id: '77', last_login_at: '2026-01-02' },
      { user_id: 9, provider: 'google', provider_user_id: '88', last_login_at: '2026-01-03' },
      { user_id: 9, provider: 'x', provider_user_id: '99', last_login_at: '2026-01-01' },
      { user_id: 10, provider: 'x', provider_user_id: '5', last_login_at: '2026-01-01' }
    ]

    expect(await latestIdentities(db.client, [9, 11])).toEqual(
      new Map([[9, { provider: 'google', providerUserId: '88' }]])
    )
  })

  it('comes back empty when the read fails', async () => {
    db.failReads.add('user_identities')

    expect(await latestIdentities(db.client, [9])).toEqual(new Map())
  })
})

describe('accountIdFor', () => {
  it('keeps GitHub and X ids raw and namespaces Google’s', () => {
    expect(accountIdFor('github', '77')).toBe('77')
    expect(accountIdFor('x', '77')).toBe('77')
    expect(accountIdFor('google', '77')).toBe('google:77')
  })
})
