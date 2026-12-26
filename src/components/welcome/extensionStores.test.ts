import { describe, expect, it } from 'vitest'
import {
  SIGNAL_ROW_SIZE,
  launchHref,
  launchPlan,
  runningBrowser,
  signalSurfaces,
  storeCta,
  storeNote
} from './extensionStores'

const CHROME = { family: 'chrome' as const, cta: 'Add to Chrome' }
const FIREFOX = { family: 'firefox' as const, cta: 'Add to Firefox' }

describe('runningBrowser', () => {
  it('names the browser in use, with its own mark', () => {
    expect(runningBrowser('chrome', null)).toEqual({ name: 'Chrome', brand: 'chrome' })
    expect(runningBrowser('chrome', 'Arc')).toEqual({ name: 'Arc', brand: 'arc' })
    expect(runningBrowser('firefox', null)).toEqual({ name: 'Firefox', brand: 'firefox' })
  })
})

describe('store copy', () => {
  it('names the running browser on the button', () => {
    expect(storeCta(CHROME, null)).toBe('Add to Chrome')
    expect(storeCta(CHROME, 'Brave')).toBe('Add to Brave')
    expect(storeCta(FIREFOX, null)).toBe('Add to Firefox')
  })

  it('tells a fork the Chrome store is for it too', () => {
    expect(storeNote(CHROME, 'Opera')).toBe('Opera installs from this store too.')
    expect(storeNote(CHROME, 'Edge')).toContain('It asks once to allow it')
    expect(storeNote(CHROME, null)).toContain('Chrome asks you to confirm')
  })
})

describe('signalSurfaces', () => {
  it('fills the row from the fallback list when the loadout is empty', () => {
    const ids = signalSurfaces([]).map((s) => s.id)
    expect(ids).toEqual(['chatgpt', 'claude', 'gemini', 'perplexity', 'grok'])
  })

  it('leads with the picked tools, in pick order, then tops up', () => {
    const ids = signalSurfaces(['grok', 'lovable']).map((s) => s.id)
    expect(ids).toEqual(['grok', 'lovable', 'chatgpt', 'claude', 'gemini'])
    expect(ids).toHaveLength(SIGNAL_ROW_SIZE)
  })

  it('skips tools with no browser surface and never repeats one', () => {
    const ids = signalSurfaces(['cursor', 'claude-code', 'codex', 'claude', 'other']).map(
      (s) => s.id
    )
    expect(ids).toEqual(['claude', 'chatgpt', 'gemini', 'perplexity', 'grok'])
  })

  it('opens every surface at a real host', () => {
    for (const surface of signalSurfaces(['copilot', 'v0', 'bolt', 'replit', 'midjourney'])) {
      expect(surface.href.startsWith('https://')).toBe(true)
      expect(surface.href).toContain(surface.host.split('/')[0])
    }
  })
})

describe('launchPlan', () => {
  it('leads with the first picked tool that can take a prompt', () => {
    const { lead, others } = launchPlan(['midjourney', 'claude'])
    expect(lead.id).toBe('claude')
    expect(others.map((s) => s.id)).toEqual(['midjourney', 'chatgpt', 'gemini', 'perplexity'])
  })

  it('falls back to ChatGPT when no picked tool takes one', () => {
    const { lead, others } = launchPlan(['v0', 'lovable', 'bolt', 'replit', 'midjourney'])
    expect(lead.id).toBe('chatgpt')
    expect(others).toHaveLength(SIGNAL_ROW_SIZE)
  })
})

describe('launchHref', () => {
  const surface = (id: string) => {
    const found = signalSurfaces([id])[0]
    if (found?.id !== id) throw new Error(`no surface for ${id}`)
    return found
  }

  it('carries the prompt, encoded, where the tool accepts one', () => {
    const href = launchHref(surface('chatgpt'), 'Why & how? 100%')
    expect(new URL(href).searchParams.get('prompt')).toBe('Why & how? 100%')
  })

  it('opens the plain page where it does not', () => {
    expect(launchHref(surface('gemini'), 'Hi')).toBe('https://gemini.google.com')
  })
})
