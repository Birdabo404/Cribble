import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  fetchActiveSeasonWindow,
  fetchSeasonState,
  resetSeasonCache,
  SEASON_CACHE_TTL_MS
} from './seasonServer'

function makeSeasonsClient(options: {
  rows?: Array<Record<string, unknown>>
  activeRow?: Record<string, unknown> | null
  error?: { message: string } | null
}) {
  let calls = 0
  const client = {
    from: () => {
      let isMaybeSingle = false
      /* eslint-disable @typescript-eslint/no-explicit-any */
      const builder: any = {
        select: () => builder,
        eq: () => builder,
        order: () => builder,
        limit: () => builder,
        maybeSingle: async () => {
          isMaybeSingle = true
          calls += 1
          if (options.error) return { data: null, error: options.error }
          return { data: options.activeRow ?? null, error: null }
        },
        then: (resolve: any, reject: any) => {
          if (isMaybeSingle) return Promise.resolve().then(resolve, reject)
          calls += 1
          const res = options.error
            ? { data: null, error: options.error }
            : { data: options.rows ?? [], error: null }
          return Promise.resolve(res).then(resolve, reject)
        }
      }
      /* eslint-enable @typescript-eslint/no-explicit-any */
      return builder
    }
  } as unknown as SupabaseClient
  return { client, getCalls: () => calls }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-08-26T12:00:00.000Z'))
  resetSeasonCache()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('seasonServer caching', () => {
  it('caches fetchSeasonState for SEASON_CACHE_TTL_MS and expires afterward', async () => {
    const { client, getCalls } = makeSeasonsClient({
      rows: [
        {
          id: 1,
          number: 1,
          name: 'Season 1',
          starts_at: '2026-07-01T00:00:00.000Z',
          ends_at: '2026-10-01T00:00:00.000Z',
          status: 'active'
        }
      ]
    })

    const first = await fetchSeasonState(client)
    const second = await fetchSeasonState(client)
    expect(first.current?.number).toBe(1)
    expect(second).toEqual(first)
    expect(getCalls()).toBe(1)

    vi.advanceTimersByTime(SEASON_CACHE_TTL_MS)
    await fetchSeasonState(client)
    expect(getCalls()).toBe(2)
  })

  it('caches fetchActiveSeasonWindow and never caches DB errors', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const failing = makeSeasonsClient({ error: { message: 'timeout' } })
    const failedRes = await fetchActiveSeasonWindow(failing.client)
    expect(failedRes).toEqual({ available: false, window: null })

    // Next call retries immediately because errors are not cached.
    const healthy = makeSeasonsClient({
      activeRow: {
        starts_at: '2026-07-01T00:00:00.000Z',
        ends_at: '2026-10-01T00:00:00.000Z'
      }
    })
    const ok1 = await fetchActiveSeasonWindow(healthy.client)
    const ok2 = await fetchActiveSeasonWindow(healthy.client)
    expect(ok1.available).toBe(true)
    expect(ok1.window).not.toBeNull()
    expect(ok2).toEqual(ok1)
    expect(healthy.getCalls()).toBe(1)
    warnSpy.mockRestore()
  })
})
