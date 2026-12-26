import { describe, expect, it } from 'vitest'
import {
  countsBrowserTime,
  handoffKind,
  handoffPath,
  introDestination,
  type IntroRouteInput
} from './welcomeRoute'

describe('introDestination', () => {
  const returning: IntroRouteInput = {
    alreadyOnboarded: true,
    saved: null,
    verdict: 'allow',
    tokenSetupRequested: false,
    onPhone: false,
    needsExtension: true,
    signalVerified: true
  }
  const fresh: IntroRouteInput = { ...returning, alreadyOnboarded: false, signalVerified: false }

  it('starts a new account on the questions, or where it stopped', () => {
    expect(introDestination(fresh)).toBe('questions')
    expect(introDestination({ ...fresh, saved: { stage: 'goal', fresh: false } })).toBe('resume')
  })

  it('puts a reload during setup back on the setup stage', () => {
    for (const stage of ['extension', 'agent'] as const) {
      expect(introDestination({ ...returning, saved: { stage, fresh: true } })).toBe('resume')
      expect(introDestination({ ...returning, saved: { stage, fresh: false } })).toBe('leave')
    }
  })

  it('sends a returning player without the extension to install it', () => {
    expect(introDestination({ ...returning, verdict: 'install' })).toBe('extension')
  })

  it('opens the agent stage from the link a phone sent', () => {
    expect(introDestination({ ...returning, tokenSetupRequested: true })).toBe('agent')
    expect(introDestination({ ...fresh, tokenSetupRequested: true })).toBe('questions')
  })

  describe('on a phone', () => {
    const phone: IntroRouteInput = { ...returning, onPhone: true, signalVerified: false }

    it('hands off an account that has never tracked anything', () => {
      expect(introDestination(phone)).toBe('extension')
    })

    it('lets everyone else through to the app', () => {
      expect(introDestination({ ...phone, signalVerified: true })).toBe('leave')
      expect(introDestination({ ...phone, needsExtension: false })).toBe('leave')
      // Unknown is not proof of "never": don't hold someone on a failed read.
      expect(introDestination({ ...phone, signalVerified: null })).toBe('leave')
    })
  })
})

describe('handoffKind', () => {
  const desktop = { onPhone: false, capableBrowser: true, detected: false }
  const phone = { onPhone: true, capableBrowser: false, detected: false }

  it('never interrupts a computer that can install', () => {
    expect(handoffKind({ stage: 'extension', ...desktop })).toBeNull()
    expect(handoffKind({ stage: 'agent', ...desktop })).toBeNull()
  })

  it('hands both setup stages off on a phone', () => {
    expect(handoffKind({ stage: 'extension', ...phone })).toBe('phone-extension')
    expect(handoffKind({ stage: 'agent', ...phone })).toBe('phone-tokens')
  })

  it('hands off a desktop browser with no store listing', () => {
    expect(handoffKind({ stage: 'extension', ...phone, onPhone: false })).toBe('browser')
  })

  it('runs the real stage wherever the extension answers', () => {
    expect(handoffKind({ stage: 'extension', ...phone, detected: true })).toBeNull()
  })

  it('leaves the questions alone', () => {
    expect(handoffKind({ stage: 'mode', ...phone })).toBeNull()
  })
})

describe('handoffPath', () => {
  it('sends the token handoff to the agent stage', () => {
    expect(handoffPath('phone-tokens')).toBe('/welcome?setup=tokens')
    expect(handoffPath('phone-extension')).toBe('/welcome')
  })
})

describe('countsBrowserTime', () => {
  it('is false only for teams and token-only accounts', () => {
    expect(countsBrowserTime('solo', 'browser')).toBe(true)
    expect(countsBrowserTime('solo', 'both')).toBe(true)
    expect(countsBrowserTime('solo', null)).toBe(true)
    expect(countsBrowserTime('solo', 'tokens')).toBe(false)
    expect(countsBrowserTime('team', 'browser')).toBe(false)
  })
})
