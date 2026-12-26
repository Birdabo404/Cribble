import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GoogleProfile } from './google'
import { openPendingSignup, PENDING_SIGNUP_MAX_AGE, sealPendingSignup } from './pendingSignup'

const profile: GoogleProfile = {
  sub: '108176814619778619437',
  name: 'María Santos 🎓',
  picture: 'https://lh3.googleusercontent.com/a/maria=s400-c',
  email: {
    email: 'maria@carsu.edu.ph',
    email_verified: true,
    email_domain: 'carsu.edu.ph',
    hosted_domain: 'carsu.edu.ph',
    is_edu: true
  }
}

describe('the pending signup cookie', () => {
  beforeEach(() => {
    vi.stubEnv('GOOGLE_CLIENT_ID', 'client-id')
    vi.stubEnv('GOOGLE_CLIENT_SECRET', 'secret')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.useRealTimers()
  })

  it('opens to the profile it was sealed with', () => {
    expect(openPendingSignup(sealPendingSignup(profile))).toEqual(profile)
  })

  it('shows nothing of the profile, and never repeats itself', () => {
    const sealed = sealPendingSignup(profile)
    expect(Buffer.from(sealed, 'base64url').toString('latin1')).not.toContain('carsu')
    expect(sealPendingSignup(profile)).not.toBe(sealed)
  })

  it('does not open once any byte has changed', () => {
    const bytes = Buffer.from(sealPendingSignup(profile), 'base64url')
    for (let i = 0; i < bytes.length; i++) {
      const altered = Buffer.from(bytes)
      altered[i] ^= 1
      expect(openPendingSignup(altered.toString('base64url'))).toBeNull()
    }
  })

  it('does not open when cut short', () => {
    const bytes = Buffer.from(sealPendingSignup(profile), 'base64url')
    for (const length of [0, 11, 12, 16, 27, 28, bytes.length - 1]) {
      expect(openPendingSignup(bytes.subarray(0, length).toString('base64url'))).toBeNull()
    }
  })

  it('opens only with the secret that sealed it', () => {
    const sealed = sealPendingSignup(profile)
    vi.stubEnv('GOOGLE_CLIENT_SECRET', 'rotated')
    expect(openPendingSignup(sealed)).toBeNull()
    vi.stubEnv('GOOGLE_CLIENT_SECRET', '')
    expect(openPendingSignup(sealed)).toBeNull()
  })

  it('expires even if the browser keeps it', () => {
    vi.useFakeTimers()
    const sealed = sealPendingSignup(profile)
    vi.advanceTimersByTime(PENDING_SIGNUP_MAX_AGE * 1000 - 1)
    expect(openPendingSignup(sealed)).toEqual(profile)
    vi.advanceTimersByTime(1)
    expect(openPendingSignup(sealed)).toBeNull()
  })

  it.each([undefined, '', 'garbage', JSON.stringify(profile)])('reads %j as none', (cookie) => {
    expect(openPendingSignup(cookie)).toBeNull()
  })
})
