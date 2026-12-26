import { NextRequest, NextResponse } from 'next/server'
import { describe, expect, it } from 'vitest'
import { isMobileUserAgent } from './mobileUserAgent'
import {
  decideNewSignup,
  linkableInvite,
  loginUrl,
  parseSignupIntent,
  SIGNUP_INTENT_COOKIE,
  stashSignupIntent
} from './signupIntent'

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1'
const IOS_CHROME =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.0.0 Mobile/15E148 Safari/604.1'
const PIXEL =
  'Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'
const ANDROID_TABLET =
  'Mozilla/5.0 (Linux; Android 15; SM-X910) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
const MAC_CHROME =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
const WINDOWS_FIREFOX =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0'
const CHROMEBOOK =
  'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'

function callback(ua: string | null, intent?: string): NextRequest {
  const headers = new Headers()
  if (ua) headers.set('user-agent', ua)
  if (intent) headers.set('cookie', `${SIGNUP_INTENT_COOKIE}=${intent}`)
  return new NextRequest('https://cribble.dev/api/auth/github/callback', { headers })
}

describe('isMobileUserAgent', () => {
  it.each([IPHONE, IOS_CHROME, PIXEL, ANDROID_TABLET])('matches %s', (ua) => {
    expect(isMobileUserAgent(ua)).toBe(true)
  })

  it.each([MAC_CHROME, WINDOWS_FIREFOX, CHROMEBOOK, '', null, undefined])(
    'does not match %s',
    (ua) => {
      expect(isMobileUserAgent(ua)).toBe(false)
    }
  )
})

describe('decideNewSignup', () => {
  it('hands a new phone visitor off to a desktop', () => {
    expect(decideNewSignup(callback(IPHONE))).toEqual({ action: 'handoff' })
    expect(decideNewSignup(callback(IPHONE, 'nonsense'))).toEqual({ action: 'handoff' })
  })

  it('creates a tokens-only account from a phone', () => {
    expect(decideNewSignup(callback(PIXEL, 'tokens_only'))).toEqual({
      action: 'create',
      metadata: { count_mode: 'tokens' }
    })
  })

  it('creates a normal account on a desktop', () => {
    expect(decideNewSignup(callback(MAC_CHROME))).toEqual({ action: 'create', metadata: {} })
    expect(decideNewSignup(callback(null))).toEqual({ action: 'create', metadata: {} })
  })

  it('honours sign-in-only even when the UA reads as a desktop (iPadOS)', () => {
    expect(decideNewSignup(callback(MAC_CHROME, 'existing'))).toEqual({ action: 'handoff' })
  })
})

describe('stashSignupIntent', () => {
  const stash = (url: string) => {
    const response = NextResponse.redirect('https://github.com/login/oauth/authorize')
    stashSignupIntent(new NextRequest(url), response)
    return response.cookies.get(SIGNUP_INTENT_COOKIE)
  }

  it('parks a known intent in a short-lived httpOnly cookie', () => {
    expect(stash('https://cribble.dev/api/auth/github?intent=tokens_only')).toMatchObject({
      value: 'tokens_only',
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 600
    })
  })

  it('clears an intent left by an earlier attempt', () => {
    expect(stash('https://cribble.dev/api/auth/github')?.value).toBe('')
    expect(stash('https://cribble.dev/api/auth/github?intent=admin')?.value).toBe('')
  })
})

describe('parseSignupIntent', () => {
  it('only accepts the literals', () => {
    expect(parseSignupIntent('tokens_only')).toBe('tokens_only')
    expect(parseSignupIntent('existing')).toBe('existing')
    expect(parseSignupIntent('TOKENS_ONLY')).toBeNull()
    expect(parseSignupIntent(['tokens_only'])).toBeNull()
    expect(parseSignupIntent(undefined)).toBeNull()
  })
})

describe('linkableInvite / loginUrl', () => {
  it('normalizes a real code and drops anything else', () => {
    expect(linkableInvite(' crib-ab2c-de3f ')).toBe('CRIB-AB2C-DE3F')
    expect(linkableInvite('"><script>')).toBeNull()
    expect(linkableInvite('%')).toBeNull()
    expect(linkableInvite(undefined)).toBeNull()
  })

  it('builds the handoff and share links', () => {
    expect(loginUrl('https://cribble.dev', { invite: null })).toBe('https://cribble.dev/login')
    expect(loginUrl('https://cribble.dev', { invite: 'CRIB-AB2C-DE3F' })).toBe(
      'https://cribble.dev/login?invite=CRIB-AB2C-DE3F'
    )
    expect(
      loginUrl('https://cribble.dev', { invite: 'CRIB-AB2C-DE3F', handoff: true })
    ).toBe('https://cribble.dev/login?handoff=desktop&invite=CRIB-AB2C-DE3F')
  })
})
