import { describe, expect, it } from 'vitest'
import { signalNote, signalStatus } from './SignalBeat'
import { STARTER_PROMPTS, nextPromptIndex } from './starterPrompts'
import { handoffCopy } from './WelcomeHandoff'

describe('handoffCopy', () => {
  it('names the browsers the link has to be opened in', () => {
    for (const kind of ['phone-extension', 'browser'] as const) {
      expect(handoffCopy(kind, 'Chrome or Firefox').body).toContain('Chrome or Firefox')
    }
  })

  it('does not ask a token-only account for a browser', () => {
    const copy = handoffCopy('phone-tokens', 'Chrome or Firefox')
    expect(Object.values(copy).join(' ')).not.toContain('Chrome')
  })
})

describe('signalStatus', () => {
  it('says what the extension caught, but not that it is done', () => {
    expect(signalStatus({ points: 12, domain: 'claude.ai' }, null)).toEqual({
      kind: 'waiting',
      title: '+12 points from claude.ai'
    })
    expect(signalStatus({ points: null, domain: null }, null)).toEqual({
      kind: 'waiting',
      title: 'Counted'
    })
  })

  it('listens, naming the tool that was opened', () => {
    expect(signalStatus(null, null).kind).toBe('live')
    expect(signalStatus(null, { host: 'claude.ai' }).title).toBe('Listening for claude.ai')
  })
})

describe('signalNote', () => {
  const prefill = { kind: 'prefill' as const, href: (q: string) => q }

  it('tells the user what to do with the prompt', () => {
    expect(signalNote(null, { label: 'ChatGPT', prompt: prefill }, false)).toContain('Send it')
    expect(signalNote(null, { label: 'Gemini', prompt: { kind: 'paste' } }, false)).toContain(
      'Paste it into Gemini'
    )
    expect(signalNote(null, { label: 'v0', prompt: { kind: 'none' } }, false)).not.toMatch(/prompt/i)
  })

  it('explains a silence', () => {
    expect(signalNote(null, { label: 'ChatGPT', prompt: prefill }, true)).toContain('Nothing yet')
    expect(signalNote({ points: 12, domain: null }, null, true)).toContain('30 seconds')
  })
})

describe('starter prompts', () => {
  it('cycles through all of them and starts over', () => {
    const seen = new Set<number>()
    let index = 0
    for (let i = 0; i < STARTER_PROMPTS.length; i++) {
      seen.add(index)
      index = nextPromptIndex(index)
    }
    expect(seen.size).toBe(STARTER_PROMPTS.length)
    expect(index).toBe(0)
  })
})
