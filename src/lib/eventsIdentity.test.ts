import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  buildEventsUserInsertFields,
  getEventsIdentityColumn,
  resetEventsIdentityCache
} from './eventsIdentity'

function makeProbeClient(
  handler: (column: string, value: unknown) => { error: { message: string } | null }
) {
  const calls: Array<[string, unknown]> = []
  const client = {
    from: () => {
      let col = ''
      let val: unknown
      /* eslint-disable @typescript-eslint/no-explicit-any */
      const builder: any = {
        select: () => builder,
        eq: (column: string, value: unknown) => {
          col = column
          val = value
          return builder
        },
        limit: async () => {
          calls.push([col, val])
          return { data: null, ...handler(col, val) }
        }
      }
      /* eslint-enable @typescript-eslint/no-explicit-any */
      return builder
    }
  } as unknown as SupabaseClient
  return { client, calls }
}

beforeEach(() => {
  resetEventsIdentityCache()
})

describe('eventsIdentity transient error safety', () => {
  it('does not permanently cache null when the initial probe hits a transient DB timeout', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    let fail = true
    const { client, calls } = makeProbeClient((column) => {
      if (fail) {
        return { error: { message: 'canceling statement due to statement timeout' } }
      }
      return column === 'twitter_user_id'
        ? { error: null }
        : { error: { message: 'invalid input syntax for type uuid' } }
    })

    // First call during outage fails cleanly without poisoning the cache.
    expect(await getEventsIdentityColumn(client)).toBeNull()

    // Once DB recovers, the next call succeeds and caches twitter_user_id.
    fail = false
    expect(await getEventsIdentityColumn(client)).toBe('twitter_user_id')
    expect(await getEventsIdentityColumn(client)).toBe('twitter_user_id')

    // Only 2 probes total (failed probe + successful probe; 3rd call hit cache).
    expect(calls).toHaveLength(2)
    warnSpy.mockRestore()
  })

  it('does not permanently cache userIdAcceptsUuidMode=false on transient DB errors', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    let failUuidProbe = true
    const { client } = makeProbeClient((column, value) => {
      if (column === 'twitter_user_id') return { error: null }
      if (column === 'user_id' && typeof value === 'string') {
        return failUuidProbe
          ? { error: { message: 'TimeoutError: The operation was aborted due to timeout' } }
          : { error: null }
      }
      return { error: null }
    })

    // Outage during UUID probe omits compat UUID once, without poisoning cache.
    expect(await buildEventsUserInsertFields(client, 42)).toEqual({ twitter_user_id: 42 })

    // After recovery, compat UUID is populated and cached.
    failUuidProbe = false
    expect(await buildEventsUserInsertFields(client, 42)).toEqual({
      twitter_user_id: 42,
      user_id: '00000000-0000-0000-0000-000000000042'
    })
    warnSpy.mockRestore()
  })
})
