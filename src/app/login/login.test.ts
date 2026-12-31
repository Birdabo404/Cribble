import { describe, expect, it } from 'vitest'
import { formatKey, keyPayload } from './inviteKey'
import { loginErrorMessage } from './loginErrors'
import { parseLastProvider } from '@/lib/auth/lastProvider'

describe('invite key cells', () => {
  it('fills from a full key, however it was pasted', () => {
    expect(keyPayload(' crib-ab2c-de3f ')).toBe('AB2CDE3F')
    expect(keyPayload('CRIBAB2CDE3F')).toBe('AB2CDE3F')
    expect(keyPayload('AB2C-DE3F')).toBe('AB2CDE3F')
  })

  it('keeps a payload that merely starts with the prefix letters', () => {
    expect(keyPayload('CRIBAB2C')).toBe('CRIBAB2C')
  })

  it('only yields a key once all eight characters are there', () => {
    expect(formatKey('AB2CDE3')).toBeNull()
    expect(formatKey('AB2CDE3F')).toBe('CRIB-AB2C-DE3F')
  })
})

describe('loginErrorMessage', () => {
  it('falls back to a provider message for OAuth errors without their own copy', () => {
    expect(loginErrorMessage('github_user_lookup_failed')).toMatch(/^GitHub sign-in failed/)
    expect(loginErrorMessage('twitter_token_failed')).toMatch(/^X sign-in failed/)
    expect(loginErrorMessage('google_token_failed')).toMatch(/^Google sign-in failed/)
  })

  it('does not tell someone to retry a login that will always be refused', () => {
    for (const key of ['github_account_conflict', 'twitter_account_conflict']) {
      expect(loginErrorMessage(key)).toMatch(/different sign-in/)
      expect(loginErrorMessage(key)).not.toMatch(/try again/)
    }
  })

  it('ignores unknown keys instead of echoing them', () => {
    expect(loginErrorMessage('<script>')).toBeNull()
    expect(loginErrorMessage('toString')).toBeNull()
    expect(loginErrorMessage(null)).toBeNull()
  })
})

describe('parseLastProvider', () => {
  it('accepts only github, google and twitter', () => {
    expect(parseLastProvider('github')).toBe('github')
    expect(parseLastProvider('google')).toBe('google')
    expect(parseLastProvider('twitter')).toBe('twitter')
  })

  it('rejects missing or tampered cookie values', () => {
    for (const value of [
      undefined,
      null,
      '',
      'facebook',
      'x',
      'twitter.com',
      'GitHub',
      'github ',
      'toString',
      '__proto__',
      '{"provider":"github","email":"a@b.c"}',
      'github,email:a@b.c'
    ]) {
      expect(parseLastProvider(value)).toBeNull()
    }
  })
})
