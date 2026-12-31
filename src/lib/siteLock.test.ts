import { describe, expect, it } from 'vitest'
import { PROFILE_USERNAME_RE } from './publicProfile'
import { isAllowedDuringLock } from './siteLock'

describe('isAllowedDuringLock — unfurl cards', () => {
  it('lets crawlers fetch the generated cards for the public pages', () => {
    expect(isAllowedDuringLock('/opengraph-image')).toBe(true)
    expect(isAllowedDuringLock('/opengraph-image.png')).toBe(true)
    expect(isAllowedDuringLock('/status/opengraph-image')).toBe(true)
    expect(isAllowedDuringLock('/status/opengraph-image.png')).toBe(true)
    expect(isAllowedDuringLock('/u/birdabo/opengraph-image')).toBe(true)
  })

  it('keeps the status page and its API lane open', () => {
    expect(isAllowedDuringLock('/status')).toBe(true)
    expect(isAllowedDuringLock('/api/status')).toBe(true)
  })

  it('does not open anything else under /status or /api/status', () => {
    expect(isAllowedDuringLock('/status/anything')).toBe(false)
    expect(isAllowedDuringLock('/api/status/log')).toBe(false)
    expect(isAllowedDuringLock('/status/twitter-image')).toBe(false)
  })
})

describe('isAllowedDuringLock — signing in', () => {
  it('opens every step from /login to /welcome', () => {
    for (const path of [
      '/login',
      '/api/auth/google',
      '/api/auth/google/callback',
      '/signup/complete',
      '/api/auth/google/handle',
      '/api/auth/google/complete',
      '/welcome'
    ]) {
      expect(isAllowedDuringLock(path)).toBe(true)
    }
  })

  it('opens nothing else under /signup', () => {
    expect(isAllowedDuringLock('/signup/other')).toBe(false)
  })
})

describe('isAllowedDuringLock - nav user search', () => {
  it('opens the user search lane behind allowlisted nav pages, and nothing adjacent', () => {
    expect(isAllowedDuringLock('/api/users/search')).toBe(true)
    expect(isAllowedDuringLock('/api/users/search/')).toBe(true)
    expect(isAllowedDuringLock('/api/users/search/extra')).toBe(false)
    expect(isAllowedDuringLock('/api/users')).toBe(false)
    expect(isAllowedDuringLock('/api/users/')).toBe(false)
  })
})

describe('isAllowedDuringLock - 2026 wrapped allowlist', () => {
  it('allows exact 2026 wrapped API and page paths with optional trailing slash', () => {
    for (const path of [
      '/api/wrapped/2026',
      '/api/wrapped/2026/',
      '/api/wrapped/2026/birdabo',
      '/api/wrapped/2026/birdabo/',
      '/wrapped/2026',
      '/wrapped/2026/',
      '/wrapped/2026/birdabo',
      '/wrapped/2026/birdabo/',
      '/wrapped/2026/opengraph-image',
      '/wrapped/2026/opengraph-image.png',
      '/wrapped/2026/opengraph-image/',
      '/wrapped/2026/birdabo/opengraph-image',
      '/wrapped/2026/birdabo/opengraph-image.png',
      '/wrapped/2026/birdabo/opengraph-image/',
      '/wrapped/2026/birdabo/opengraph-image.png/'
    ]) {
      expect(isAllowedDuringLock(path)).toBe(true)
    }
  })

  it('allows username segments only when they match PROFILE_USERNAME_RE', () => {
    const candidates = [
      'a',
      'A',
      'birdabo',
      'user.name-1_2',
      'a'.repeat(40),
      'a'.repeat(41),
      '',
      '.',
      'bad user',
      'user%20name',
      'user@name',
      'user/name',
      'user\\name',
      'birdabo?x=1',
      'twitter-image'
    ]
    for (const username of candidates) {
      if (username === '') {
        expect(isAllowedDuringLock('/api/wrapped/2026/')).toBe(true)
        expect(isAllowedDuringLock('/wrapped/2026/')).toBe(true)
        continue
      }
      if (username.includes('?')) continue
      const expected = PROFILE_USERNAME_RE.test(username)
      expect(isAllowedDuringLock(`/api/wrapped/2026/${username}`)).toBe(expected)
      expect(isAllowedDuringLock(`/wrapped/2026/${username}`)).toBe(expected)
    }
  })

  it('blocks other years, extra path segments, and non-allowlisted wrapped routes', () => {
    for (const path of [
      '/api/wrapped/2025',
      '/api/wrapped/2025/birdabo',
      '/wrapped/2025',
      '/wrapped/2025/birdabo',
      '/api/wrapped/2027',
      '/wrapped/2027',
      '/wrapped/2026/birdabo/extra',
      '/api/wrapped/2026/birdabo/extra',
      '/api/wrapped/2026/birdabo/opengraph-image',
      '/wrapped/2026/opengraph-image/extra',
      '/wrapped/2026/birdabo/opengraph-image/extra',
      '/api/wrapped',
      '/api/wrapped/',
      '/wrapped',
      '/wrapped/',
      '/wrapped/2026//',
      '/api/wrapped//birdabo'
    ]) {
      expect(isAllowedDuringLock(path)).toBe(false)
    }
  })
})
