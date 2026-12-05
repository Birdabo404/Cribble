import { describe, expect, it } from 'vitest'
import { isGeckoUserAgent } from '@/lib/browserEngine'
import {
  MOTION_KEY,
  NAV_BOOT_SCRIPT,
  NAV_EXPANDED_KEY,
  NAV_POSITION_DEFAULT,
  NAV_POSITION_KEY,
  resolveNavPosition
} from './navBoot'

describe('resolveNavPosition', () => {
  it('defaults to the left rail when nothing is stored', () => {
    expect(NAV_POSITION_DEFAULT).toBe('left')
    expect(resolveNavPosition(null)).toBe('left')
    expect(resolveNavPosition(undefined)).toBe('left')
    expect(resolveNavPosition('')).toBe('left')
    expect(resolveNavPosition('nope')).toBe('left')
  })

  it('honors an explicit stored position', () => {
    expect(resolveNavPosition('left')).toBe('left')
    expect(resolveNavPosition('top')).toBe('top')
  })
})

// Runs the inlined script against stand-ins for the three globals it
// touches and returns the <html> dataset it produced.
function runBootScript(userAgent: string, stored: Record<string, string> = {}) {
  const dataset: Record<string, string> = {}
  new Function('document', 'navigator', 'localStorage', NAV_BOOT_SCRIPT)(
    { documentElement: { dataset } },
    { userAgent },
    { getItem: (key: string) => stored[key] ?? null }
  )
  return dataset
}

const UA = {
  firefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:126.0) Gecko/20100101 Firefox/126.0',
  chrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  safari:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
  firefoxIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/126.0 Mobile/15E148 Safari/605.1.15'
}

describe('NAV_BOOT_SCRIPT', () => {
  it('falls back to the same default as resolveNavPosition', () => {
    expect(NAV_BOOT_SCRIPT).toContain(`p==='left'||p==='top'?p:'${NAV_POSITION_DEFAULT}'`)
    expect(runBootScript(UA.chrome).navPos).toBe(NAV_POSITION_DEFAULT)
  })

  it('seeds stored nav and motion preferences', () => {
    const dataset = runBootScript(UA.chrome, {
      [NAV_POSITION_KEY]: 'top',
      [NAV_EXPANDED_KEY]: '1',
      [MOTION_KEY]: 'reduced'
    })
    expect(dataset).toEqual({ navPos: 'top', navExp: '1', motion: 'reduced' })
  })

  it('stamps the engine on Gecko only, agreeing with isGeckoUserAgent', () => {
    for (const ua of Object.values(UA)) {
      expect(runBootScript(ua).engine).toBe(isGeckoUserAgent(ua) ? 'gecko' : undefined)
    }
    expect(runBootScript(UA.firefox).engine).toBe('gecko')
    expect(runBootScript(UA.chrome).engine).toBeUndefined()
  })
})
