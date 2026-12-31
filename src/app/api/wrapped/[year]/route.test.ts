import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { sessionMock, serviceMock, computeWrapMock } = vi.hoisted(() => ({
  sessionMock: vi.fn(),
  serviceMock: vi.fn(),
  computeWrapMock: vi.fn()
}))

vi.mock('@/lib/sessionAuth', () => ({ getSessionUserId: sessionMock }))
vi.mock('@/lib/supabaseServer', () => ({ createServiceClient: serviceMock }))
vi.mock('@/lib/wrapped/computeWrap', () => ({
  WRAP_2026_RANGE: {
    kind: 'year',
    label: '2026',
    start: '2026-01-01',
    end: '2026-12-31'
  },
  computeWrap: computeWrapMock
}))

import { GET } from './route'

const SAMPLE_WRAP = {
  version: 1,
  user: { username: 'birdabo', displayName: 'Bird', avatarUrl: null, isPro: false },
  range: {
    kind: 'year',
    label: '2026',
    start: '2026-01-01',
    end: '2026-12-31',
    timezone: 'UTC',
    trackedSince: '2026-07-15'
  },
  totals: { activeMs: 1_000, activeDays: 10, sessions: 5, visits: 20 },
  topTools: [],
  busiestDay: { date: '2026-07-15', activeMs: 100, tokens: 0 },
  longestStreak: { days: 2, start: '2026-07-15', end: '2026-07-16' },
  peakHour: 14,
  tokens: null,
  rank: null,
  daily: [],
  persona: 'explorer',
  empty: false
}

beforeEach(() => {
  sessionMock.mockReset()
  serviceMock.mockReset()
  computeWrapMock.mockReset()
  sessionMock.mockResolvedValue({ ok: true, userId: 42 })
  serviceMock.mockReturnValue({ from: vi.fn() })
  computeWrapMock.mockResolvedValue(SAMPLE_WRAP)
})

describe('GET /api/wrapped/[year]', () => {
  it('exports force-dynamic', async () => {
    const mod = await import('./route')
    expect(mod.dynamic).toBe('force-dynamic')
  })

  it('returns 404 with private, no-store and no session or DB calls for bad years', async () => {
    for (const year of ['2025', '2027', 'foo']) {
      const response = await GET(new NextRequest(`https://cribble.dev/api/wrapped/${year}`), {
        params: Promise.resolve({ year })
      })
      expect(response.status).toBe(404)
      expect(await response.json()).toEqual({ error: 'Not found' })
      expect(response.headers.get('cache-control')).toBe('private, no-store')
    }
    expect(sessionMock).not.toHaveBeenCalled()
    expect(computeWrapMock).not.toHaveBeenCalled()
  })

  it('returns 401 and session error when signed out, with private, no-store', async () => {
    sessionMock.mockResolvedValueOnce({ ok: false, status: 401, error: 'Unauthorized' })
    const response = await GET(new NextRequest('https://cribble.dev/api/wrapped/2026'), {
      params: Promise.resolve({ year: '2026' })
    })
    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ error: 'Unauthorized' })
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(computeWrapMock).not.toHaveBeenCalled()
  })

  it('returns 503 when session lookup fails upstream, with private, no-store', async () => {
    sessionMock.mockResolvedValueOnce({ ok: false, status: 503, error: 'Session lookup failed' })
    const response = await GET(new NextRequest('https://cribble.dev/api/wrapped/2026'), {
      params: Promise.resolve({ year: '2026' })
    })
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: 'Session lookup failed' })
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  })

  it('returns 200 raw WrapData with private, no-store for the session user only', async () => {
    const response = await GET(
      new NextRequest('https://cribble.dev/api/wrapped/2026?userId=999'),
      { params: Promise.resolve({ year: '2026' }) }
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(SAMPLE_WRAP)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(computeWrapMock).toHaveBeenCalledWith(
      expect.anything(),
      42,
      expect.objectContaining({ kind: 'year', start: '2026-01-01', end: '2026-12-31' })
    )
  })
})
