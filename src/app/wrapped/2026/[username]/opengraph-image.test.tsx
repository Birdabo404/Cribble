import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { imageResponseSpy } = vi.hoisted(() => ({
  imageResponseSpy: vi.fn()
}))

vi.mock('next/og', () => ({
  ImageResponse: function MockImageResponse(element: unknown, options: unknown) {
    imageResponseSpy(element, options)
    return { element, options }
  }
}))

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'cribble.dev' })
}))

import WrapUnfurl from './opengraph-image'

function collectText(node: unknown): string {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(collectText).join(' ')
  if (typeof node === 'object' && 'props' in node) {
    const props = (node as { props?: { children?: unknown } }).props
    return collectText(props?.children)
  }
  return ''
}

describe('GET /wrapped/2026/[username]/opengraph-image', () => {
  beforeEach(() => {
    imageResponseSpy.mockReset()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sets short revalidating Cache-Control headers and renders generic card on 404', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'Not found' }), { status: 404 }))
    )

    await WrapUnfurl({ params: Promise.resolve({ username: 'privateuser' }) })

    expect(imageResponseSpy).toHaveBeenCalledTimes(1)
    const [element, options] = imageResponseSpy.mock.calls[0] as [
      unknown,
      { headers?: Record<string, string> }
    ]
    const cacheControl = options.headers?.['Cache-Control'] ?? ''
    expect(cacheControl).toBe('public, s-maxage=300, stale-while-revalidate=600')
    expect(cacheControl).not.toContain('immutable')

    const text = collectText(element)
    expect(text).toContain('Your 2026 with AI, day by day')
    expect(text).not.toContain('@privateuser')
  })

  it('omits token stats when public API returns tokens: null', async () => {
    const wrapWithoutTokens = {
      version: 1,
      user: { username: 'birdabo', displayName: 'Bird', avatarUrl: null, isPro: false },
      range: {
        kind: 'year',
        label: '2026',
        start: '2026-01-01',
        end: '2026-12-31',
        timezone: 'UTC',
        trackedSince: '2026-01-05'
      },
      totals: { activeMs: 36_000_000, activeDays: 20, sessions: 15, visits: 80 },
      topTools: [{ name: 'Cursor', company: 'Cursor', activeMs: 36_000_000, share: 1 }],
      busiestDay: { date: '2026-02-01', activeMs: 7_200_000, tokens: 0 },
      longestStreak: { days: 5, start: '2026-02-01', end: '2026-02-05' },
      peakHour: 23,
      tokens: null,
      rank: { position: 7, outOf: 200, percentile: 97 },
      daily: [{ date: '2026-02-01', activeMs: 7_200_000, tokens: 0 }],
      persona: 'night-owl',
      empty: false
    }

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(wrapWithoutTokens), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      )
    )

    await WrapUnfurl({ params: Promise.resolve({ username: 'birdabo' }) })

    expect(imageResponseSpy).toHaveBeenCalledTimes(1)
    const [element, options] = imageResponseSpy.mock.calls[0] as [
      unknown,
      { headers?: Record<string, string> }
    ]
    expect(options.headers?.['Cache-Control']).toBe(
      'public, s-maxage=300, stale-while-revalidate=600'
    )

    const text = collectText(element)
    expect(text).not.toContain('tokens')
    expect(text).toContain('#7')
  })
})
