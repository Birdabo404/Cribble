import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { db, checkRateLimitMock } = await vi.hoisted(async () => {
  const { createMemoryDb } = await import('@/lib/auth/__fixtures__/memoryDb')
  return { db: createMemoryDb(), checkRateLimitMock: vi.fn() }
})

vi.mock('@/lib/supabaseServer', () => ({ createServiceClient: () => db.client }))

vi.mock('@/lib/rateLimit', () => ({
  checkRateLimit: checkRateLimitMock,
  createRateLimitResponse: (result: {
    limit: number
    remaining: number
    resetTime: number
    retryAfter?: number
  }) => {
    const headers = new Headers({
      'X-RateLimit-Limit': String(result.limit),
      'X-RateLimit-Remaining': String(result.remaining),
      'X-RateLimit-Reset': new Date(result.resetTime).toISOString()
    })
    if (result.retryAfter) headers.set('Retry-After', String(result.retryAfter))
    return headers
  },
  rateLimitConfigs: { api: { windowMs: 60_000, maxRequests: 60 } }
}))

vi.mock('@/lib/publicProfile', () => ({
  readAccountIsPrivate: (meta: Record<string, unknown> | null | undefined) =>
    Boolean(meta) && (meta as Record<string, unknown>).is_private === true
}))

import { GET } from './route'

let nextId = 1

function user(values: Record<string, unknown>) {
  return {
    id: nextId++,
    twitter_username: 'pilot',
    twitter_name: null,
    twitter_profile_image: null,
    status: 'active',
    metadata: {},
    user_scores: { total_score: 0 },
    ...values
  }
}

function search(q?: string, ip = '203.0.113.1') {
  const qs = q === undefined ? '' : `?q=${encodeURIComponent(q)}`
  return GET(
    new NextRequest(`http://localhost:3000/api/users/search${qs}`, {
      headers: { 'x-forwarded-for': ip }
    })
  )
}

beforeEach(() => {
  nextId = 1
  db.reset()
  checkRateLimitMock.mockReset()
  checkRateLimitMock.mockReturnValue({
    success: true,
    limit: 60,
    remaining: 59,
    resetTime: Date.now() + 60_000
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('GET /api/users/search', () => {
  it('returns HTTP 200 JSON with the mapped fields for a matching query', async () => {
    db.tables.users = [
      user({
        id: 8,
        twitter_username: 'birdabo',
        twitter_name: 'sui',
        twitter_profile_image: 'https://example.com/b.png',
        user_scores: { total_score: 81410.4 },
        metadata: { is_private: true }
      }),
      user({
        id: 13,
        twitter_username: 'Birdabo404',
        twitter_name: 'sui brain',
        twitter_profile_image: null,
        user_scores: { total_score: 25925 },
        metadata: {}
      })
    ]

    const res = await search('birdabo')

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('application/json')
    expect(await res.json()).toEqual({
      success: true,
      users: [
        {
          userId: 8,
          username: 'birdabo',
          display_name: 'sui',
          profile_image: 'https://example.com/b.png',
          score: 81410,
          isPrivate: true
        },
        {
          userId: 13,
          username: 'Birdabo404',
          display_name: 'sui brain',
          profile_image: null,
          score: 25925,
          isPrivate: false
        }
      ]
    })
  })

  it('falls back to the handle for display_name and zero for missing scores', async () => {
    db.tables.users = [
      user({
        twitter_username: 'quietpilot',
        twitter_name: null,
        user_scores: null
      })
    ]

    const res = await search('quietpilot')
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.users).toEqual([
      expect.objectContaining({
        username: 'quietpilot',
        display_name: 'quietpilot',
        score: 0,
        isPrivate: false
      })
    ])
  })

  it('returns 200 and an empty list for empty, whitespace, control-char, or bare @ queries', async () => {
    db.tables.users = [user({ twitter_username: 'birdabo' })]
    const fromSpy = vi.spyOn(db.client, 'from')

    for (const q of ['', '   ', '@', '@   ', '\u0000\u0007']) {
      const res = await search(q)
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ success: true, users: [] })
    }
    const missing = await search(undefined)
    expect(missing.status).toBe(200)
    expect(await missing.json()).toEqual({ success: true, users: [] })
    expect(fromSpy).not.toHaveBeenCalled()
  })

  it('strips a leading @ so @handle matches like handle', async () => {
    db.tables.users = [
      user({ id: 1, twitter_username: 'birdabo', user_scores: { total_score: 10 } }),
      user({ id: 2, twitter_username: 'birdabo404', user_scores: { total_score: 999 } }),
      user({ id: 3, twitter_username: 'someoneelse', twitter_name: 'birdabo fan' })
    ]

    const res = await search('@birdabo')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.users.map((u: { username: string }) => u.username)).toEqual([
      'birdabo',
      'birdabo404',
      'someoneelse'
    ])

    const padded = await search('  @birdabo  ')
    expect((await padded.json()).users[0].username).toBe('birdabo')
  })

  it('escapes LIKE wildcards so _, %, and backslash match literally', async () => {
    db.tables.users = [
      user({ twitter_username: 'j_doe', twitter_name: 'J Doe' }),
      user({ twitter_username: 'jxdoe', twitter_name: 'Jx Doe' }),
      user({ twitter_username: 'scorer', twitter_name: '100% legit' }),
      user({ twitter_username: 'scorer2', twitter_name: '1000 legit' }),
      user({ twitter_username: 'slash1', twitter_name: 'a\\b' }),
      user({ twitter_username: 'slash2', twitter_name: 'aXb' })
    ]

    const underscore = await search('j_doe')
    expect((await underscore.json()).users.map((u: { username: string }) => u.username)).toEqual([
      'j_doe'
    ])

    const percent = await search('100%')
    expect((await percent.json()).users.map((u: { username: string }) => u.username)).toEqual([
      'scorer'
    ])

    const backslash = await search('a\\b')
    expect((await backslash.json()).users.map((u: { username: string }) => u.username)).toEqual([
      'slash1'
    ])
  })

  it('hides banned, suspended, and handleless accounts while keeping private accounts visible', async () => {
    db.tables.users = [
      user({ id: 1, twitter_username: 'pilotok', user_scores: { total_score: 10 } }),
      user({ id: 2, twitter_username: 'pilotban', status: 'banned', user_scores: { total_score: 999 } }),
      user({
        id: 3,
        twitter_username: 'pilotsus',
        status: 'suspended',
        user_scores: { total_score: 888 }
      }),
      user({ id: 4, twitter_username: null, twitter_name: 'pilot ghost' }),
      user({
        id: 5,
        twitter_username: 'pilotpriv',
        metadata: { is_private: true },
        user_scores: { total_score: 20 }
      })
    ]

    const res = await search('pilot')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.users.map((u: { username: string }) => u.username)).toEqual([
      'pilotpriv',
      'pilotok'
    ])
    expect(body.users[0].isPrivate).toBe(true)
  })

  it('ranks exact handle > handle prefix > name prefix > substring, then score and id', async () => {
    db.tables.users = [
      user({ id: 90, twitter_username: 'matrix2', twitter_name: 'The Neo Ship', user_scores: { total_score: 99999 } }),
      user({ id: 91, twitter_username: 'matrix1', twitter_name: 'Neo Anderson', user_scores: { total_score: 9000 } }),
      user({ id: 80, twitter_username: 'neo2', twitter_name: 'Second', user_scores: { total_score: 300 } }),
      user({ id: 70, twitter_username: 'neophyte', twitter_name: 'First', user_scores: { total_score: 500 } }),
      user({ id: 60, twitter_username: 'neo_alpha', twitter_name: null, user_scores: { total_score: 500 } }),
      user({ id: 50, twitter_username: 'neo_beta', twitter_name: null, user_scores: { total_score: 500 } }),
      user({ id: 10, twitter_username: 'neo', twitter_name: 'Exact', user_scores: { total_score: 10 } })
    ]

    const res = await search('NEO')
    expect(res.status).toBe(200)
    const body = await res.json()
    // neo_alpha (id 60) and neo_beta (id 50) share score 500 with neophyte:
    // same relevance tier → score desc, then id asc.
    expect(body.users.map((u: { username: string }) => u.username)).toEqual([
      'neo',
      'neo_beta',
      'neo_alpha',
      'neophyte',
      'neo2',
      'matrix1',
      'matrix2'
    ])
  })

  it('caps results at 8 keeping the highest-ranked and highest-scoring rows', async () => {
    db.tables.users = Array.from({ length: 12 }, (_, i) =>
      user({
        id: i + 1,
        twitter_username: `pilot${i}`,
        user_scores: { total_score: i * 10 }
      })
    )

    const body = await (await search('pilot')).json()
    expect(body.users).toHaveLength(8)
    expect(body.users[0].username).toBe('pilot11')
    expect(body.users[7].username).toBe('pilot4')
  })

  it('returns 429 with rate-limit headers when rate limited without querying users', async () => {
    checkRateLimitMock.mockReturnValueOnce({
      success: false,
      limit: 60,
      remaining: 0,
      resetTime: Date.now() + 30_000,
      retryAfter: 30
    })
    const fromSpy = vi.spyOn(db.client, 'from')

    const res = await search('birdabo')

    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toBe('30')
    expect((await res.json()).success).toBe(false)
    expect(fromSpy).not.toHaveBeenCalled()
  })

  it('returns 500 when both Supabase search queries fail', async () => {
    db.tables.users = [user({ twitter_username: 'birdabo' })]
    db.failReads.add('users')

    const res = await search('birdabo')

    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ success: false, error: 'Search failed' })
  })

  it('returns 500 when the Supabase client throws unexpectedly', async () => {
    vi.spyOn(db.client, 'from').mockImplementation(() => {
      throw new Error('unexpected boom')
    })

    const res = await search('birdabo')

    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ success: false, error: 'Unexpected error' })
  })
})
