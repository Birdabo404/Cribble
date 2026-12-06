import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { recordHypeMock, fetchSeasonMock } = vi.hoisted(() => ({
  recordHypeMock: vi.fn(),
  fetchSeasonMock: vi.fn()
}))

vi.mock('./hypeEvents', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./hypeEvents')>()
  return {
    ...actual,
    recordHypeEvents: recordHypeMock
  }
})

vi.mock('./seasonServer', () => ({
  fetchSeasonState: fetchSeasonMock
}))

import {
  BURN_BOARD_REFRESH_INTERVAL_MS,
  refreshBurnBoardSnapshot,
  resetBurnBoardSnapshotThrottle
} from './burnBoardSnapshot'

const rpcMock = vi.fn()

function makeClient(latestUpdatedAt: string | null = null) {
  return {
    rpc: rpcMock,
    from: () => {
      /* eslint-disable @typescript-eslint/no-explicit-any */
      const builder: any = {
        select: () => builder,
        order: () => builder,
        limit: () => builder,
        maybeSingle: async () => ({
          data: latestUpdatedAt ? { updated_at: latestUpdatedAt } : null,
          error: null
        })
      }
      /* eslint-enable @typescript-eslint/no-explicit-any */
      return builder
    }
  } as unknown as SupabaseClient
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-08-26T12:34:56.789Z'))
  resetBurnBoardSnapshotThrottle()
  rpcMock.mockReset()
  rpcMock.mockResolvedValue({ data: [], error: null })
  recordHypeMock.mockReset()
  recordHypeMock.mockResolvedValue(undefined)
  fetchSeasonMock.mockReset()
  fetchSeasonMock.mockResolvedValue({
    phase: 'active',
    current: {
      id: 1,
      number: 1,
      name: 'Season 1',
      startsAt: '2026-07-01T00:00:00.000Z',
      endsAt: '2026-10-01T00:00:00.000Z',
      status: 'active'
    },
    next: null
  })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('refreshBurnBoardSnapshot', () => {
  it('throttles sync-triggered refreshes and allows force:true for sharing toggles', async () => {
    const client = makeClient(null)

    await refreshBurnBoardSnapshot(client)
    await refreshBurnBoardSnapshot(client)
    expect(rpcMock).toHaveBeenCalledTimes(1)

    // Sharing opt-in/out forces an immediate reshuffle past the cooldown.
    await refreshBurnBoardSnapshot(client, { force: true })
    expect(rpcMock).toHaveBeenCalledTimes(2)

    // Subsequent normal calls remain throttled until the interval elapses.
    await refreshBurnBoardSnapshot(client)
    expect(rpcMock).toHaveBeenCalledTimes(2)

    vi.advanceTimersByTime(BURN_BOARD_REFRESH_INTERVAL_MS)
    await refreshBurnBoardSnapshot(client)
    expect(rpcMock).toHaveBeenCalledTimes(3)
  })

  it('skips when another instance refreshed burn_board_ranks within the cooldown window', async () => {
    const recent = new Date(Date.now() - 45_000).toISOString()
    const client = makeClient(recent)

    await refreshBurnBoardSnapshot(client)
    expect(rpcMock).not.toHaveBeenCalled()
  })
})
