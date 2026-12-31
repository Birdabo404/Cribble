import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ELIGIBLE_STATUS_FILTER,
  PLAYING_NOW_CACHE_REVALIDATE_SECONDS,
  PLAYING_NOW_CACHE_TTL_MS,
  PLAYING_NOW_ERROR_BACKOFF_MS,
  PLAYING_NOW_WINDOW_MS,
  fetchPlayingNowCount,
  getPlayingNow,
  playingNowCutoffIso,
  resetPlayingNowCache
} from './playingNow'

beforeEach(() => {
  resetPlayingNowCache()
})

describe('playingNow window & query', () => {
  it('computes the 5-minute cutoff ISO timestamp', () => {
    const nowMs = Date.parse('2026-12-06T16:05:00.000Z')
    expect(PLAYING_NOW_WINDOW_MS).toBe(5 * 60 * 1000)
    expect(playingNowCutoffIso(nowMs)).toBe('2026-12-06T16:00:00.000Z')
  })

  it('queries eligible users with user_scores inner join using head-only exact count', async () => {
    const gt = vi.fn().mockResolvedValue({ count: 17, error: null })
    const or = vi.fn().mockReturnValue({ gt })
    const select = vi.fn().mockReturnValue({ or })
    const from = vi.fn().mockReturnValue({ select })
    const supabase = { from } as unknown as SupabaseClient

    const nowMs = Date.parse('2026-12-06T16:05:00.000Z')
    const count = await fetchPlayingNowCount(supabase, nowMs)

    expect(count).toBe(17)
    expect(from).toHaveBeenCalledWith('users')
    expect(select).toHaveBeenCalledWith('id, user_scores!inner(user_id)', {
      count: 'exact',
      head: true
    })
    expect(or).toHaveBeenCalledWith(ELIGIBLE_STATUS_FILTER)
    expect(gt).toHaveBeenCalledWith('last_extension_sync', '2026-12-06T16:00:00.000Z')
  })

  it('throws when the count query fails or returns null', async () => {
    const gt = vi.fn().mockResolvedValue({ count: null, error: { message: 'timeout' } })
    const or = vi.fn().mockReturnValue({ gt })
    const select = vi.fn().mockReturnValue({ or })
    const from = vi.fn().mockReturnValue({ select })
    const supabase = { from } as unknown as SupabaseClient

    await expect(fetchPlayingNowCount(supabase, Date.now())).rejects.toThrow('timeout')
  })
})

describe('getPlayingNow cache & fallback', () => {
  it('caches the count for 3 minutes and refreshes after expiry', async () => {
    expect(PLAYING_NOW_CACHE_TTL_MS).toBe(180_000)
    expect(PLAYING_NOW_CACHE_REVALIDATE_SECONDS).toBe(180)

    const loader = vi.fn<[], Promise<number>>()
      .mockResolvedValueOnce(12)
      .mockResolvedValueOnce(19)

    const t0 = 1_000_000
    expect(await getPlayingNow(loader, t0)).toBe(12)
    expect(await getPlayingNow(loader, t0 + 15_000)).toBe(12)
    expect(await getPlayingNow(loader, t0 + PLAYING_NOW_CACHE_TTL_MS - 1)).toBe(12)
    expect(loader).toHaveBeenCalledTimes(1)

    expect(await getPlayingNow(loader, t0 + PLAYING_NOW_CACHE_TTL_MS)).toBe(19)
    expect(loader).toHaveBeenCalledTimes(2)
  })

  it('coalesces concurrent callers into a single refresh', async () => {
    let resolveLoader!: (value: number) => void
    const loader = vi.fn(
      () =>
        new Promise<number>((resolve) => {
          resolveLoader = resolve
        })
    )

    const t0 = 2_000_000
    const p1 = getPlayingNow(loader, t0)
    const p2 = getPlayingNow(loader, t0)
    const p3 = getPlayingNow(loader, t0)
    resolveLoader(8)

    expect(await Promise.all([p1, p2, p3])).toEqual([8, 8, 8])
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('returns null when cold and the loader fails, and backs off retries', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const loader = vi.fn<[], Promise<number>>()
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValueOnce(5)

    const t0 = 3_000_000
    expect(await getPlayingNow(loader, t0)).toBeNull()
    expect(await getPlayingNow(loader, t0 + PLAYING_NOW_ERROR_BACKOFF_MS - 1)).toBeNull()
    expect(loader).toHaveBeenCalledTimes(1)

    expect(await getPlayingNow(loader, t0 + PLAYING_NOW_ERROR_BACKOFF_MS)).toBe(5)
    expect(loader).toHaveBeenCalledTimes(2)
    warnSpy.mockRestore()
  })

  it('falls back to the last cached value on refresh failure instead of throwing', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const loader = vi.fn<[], Promise<number>>()
      .mockResolvedValueOnce(14)
      .mockRejectedValueOnce(new Error('statement timeout'))
      .mockResolvedValueOnce(21)

    const t0 = 4_000_000
    expect(await getPlayingNow(loader, t0)).toBe(14)

    const tExpired = t0 + PLAYING_NOW_CACHE_TTL_MS
    expect(await getPlayingNow(loader, tExpired)).toBe(14)
    expect(loader).toHaveBeenCalledTimes(2)

    // During backoff, stays on cached 14 without re-querying.
    expect(await getPlayingNow(loader, tExpired + 10_000)).toBe(14)
    expect(loader).toHaveBeenCalledTimes(2)

    // After backoff, refreshes cleanly.
    expect(await getPlayingNow(loader, tExpired + PLAYING_NOW_ERROR_BACKOFF_MS)).toBe(21)
    expect(loader).toHaveBeenCalledTimes(3)
    warnSpy.mockRestore()
  })
})

describe('migration 076 safety', () => {
  it('uses CREATE INDEX CONCURRENTLY IF NOT EXISTS without destructive SQL or a transaction', () => {
    const sql = readFileSync(
      path.resolve(process.cwd(), 'migrations/076_users_last_extension_sync_idx.sql'),
      'utf8'
    )
    expect(sql).toMatch(/CREATE\s+INDEX\s+CONCURRENTLY\s+IF\s+NOT\s+EXISTS/i)
    expect(sql).toMatch(/ON\s+public\.users\s*\(\s*last_extension_sync\s*\)/i)
    expect(sql).not.toMatch(/\b(BEGIN|COMMIT|DROP|TRUNCATE|DELETE|ALTER|UPDATE)\b/i)
  })
})
