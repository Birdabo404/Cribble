import { afterEach, describe, expect, it, vi } from 'vitest'
import { googleIdToken } from '@/lib/auth/__fixtures__/googleIdToken'
import { cleanDisplayName, googleConfig, readIdToken } from './google'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('googleConfig', () => {
  it.each([
    ['', ''],
    ['client-id', ''],
    ['', 'secret'],
    ['client-id', '  ']
  ])('is null for id "%s" and secret "%s"', (id, secret) => {
    vi.stubEnv('GOOGLE_CLIENT_ID', id)
    vi.stubEnv('GOOGLE_CLIENT_SECRET', secret)
    expect(googleConfig()).toBeNull()
  })

  it('trims what was pasted into the dashboard', () => {
    vi.stubEnv('GOOGLE_CLIENT_ID', ' client-id\n')
    vi.stubEnv('GOOGLE_CLIENT_SECRET', 'secret ')
    expect(googleConfig()).toEqual({ clientId: 'client-id', clientSecret: 'secret' })
  })
})

describe('readIdToken', () => {
  const read = (claims?: Record<string, unknown>) =>
    readIdToken(googleIdToken(claims), 'client-id')

  it('reads the profile', () => {
    expect(read()).toEqual({
      sub: '108176814619778619437',
      name: 'Maria Santos',
      picture: 'https://lh3.googleusercontent.com/a/maria=s400-c',
      email: {
        email: 'maria.santos@carsu.edu.ph',
        email_verified: true,
        email_domain: 'carsu.edu.ph',
        hosted_domain: 'carsu.edu.ph',
        is_edu: true
      }
    })
  })

  it.each([
    ['is for another app', { aud: 'someone-else' }],
    ['has expired', { exp: Math.floor(Date.now() / 1000) - 1 }],
    ['has no expiry', { exp: undefined }],
    ['comes from another issuer', { iss: 'https://accounts.google.com.evil.test' }],
    ['names nobody', { sub: undefined }],
    ['has an empty id', { sub: '' }],
    ['has an id too long to store', { sub: '1'.repeat(241) }]
  ])('refuses a token that %s', (_case, claims) => {
    expect(read(claims)).toBeNull()
  })

  it.each([undefined, null, '', 'not-a-token', 'a.b.c', 'e30.bnVsbA.sig'])(
    'refuses %j, which is no token',
    (token) => {
      expect(readIdToken(token, 'client-id')).toBeNull()
    }
  )

  it('keeps no email Google has not verified', () => {
    expect(read({ email: 'someone@mit.edu', email_verified: false })?.email).toEqual({
      email: null,
      email_verified: false,
      email_domain: null,
      hosted_domain: null,
      is_edu: false
    })
  })

  it.each([
    ['another host', 'https://evil.test/a.png'],
    ['plain http', 'http://lh3.googleusercontent.com/a/maria=s96-c'],
    ['something other than text', { url: 'https://lh3.googleusercontent.com/a' }],
    ['an absurdly long url', `https://lh3.googleusercontent.com/${'a'.repeat(1024)}`]
  ])('drops a picture that is %s', (_case, picture) => {
    expect(read({ picture })?.picture).toBe('')
  })

  it('works without a name or a picture', () => {
    expect(read({ name: undefined, picture: undefined })).toMatchObject({ name: '', picture: '' })
  })
})

describe('cleanDisplayName', () => {
  it('collapses whitespace, drops control characters and caps the length', () => {
    expect(cleanDisplayName('  Maria\u0000 \n Santos ')).toBe('Maria Santos')
    expect(cleanDisplayName('a'.repeat(80))).toHaveLength(50)
    expect(cleanDisplayName(42)).toBe('')
  })

  it('never leaves half an emoji at the cap', () => {
    expect(cleanDisplayName(`${'a'.repeat(49)}🎓`)).toBe('a'.repeat(49))
    expect(cleanDisplayName(`${'a'.repeat(48)}🎓`)).toBe(`${'a'.repeat(48)}🎓`)
  })
})
