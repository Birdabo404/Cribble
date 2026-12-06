import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DB_UNAVAILABLE_RETRY_AFTER_SECONDS,
  dbUnavailableHeaders,
  isDbUnavailableError
} from './dbAvailability'
import { createNoStoreFetch } from './supabaseServer'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('isDbUnavailableError', () => {
  it('classifies PostgREST pool/schema-cache and Postgres timeout/connection codes as unavailable', () => {
    expect(isDbUnavailableError({ code: 'PGRST003', message: 'pool timeout' })).toBe(true)
    expect(isDbUnavailableError({ code: 'PGRST002', message: 'schema cache load failed' })).toBe(
      true
    )
    expect(isDbUnavailableError({ code: 'PGRST000', message: 'cannot connect' })).toBe(true)
    expect(
      isDbUnavailableError({ code: '57014', message: 'canceling statement due to statement timeout' })
    ).toBe(true)
    expect(isDbUnavailableError({ code: '53300', message: 'too many connections' })).toBe(true)
    expect(isDbUnavailableError({ code: '08006', message: 'connection failure' })).toBe(true)
    expect(isDbUnavailableError({ code: '57P03', message: 'cannot connect now' })).toBe(true)
  })

  it('classifies AbortSignal TimeoutError/AbortError and gateway errors as unavailable', () => {
    const timeoutErr = new DOMException('The operation was aborted due to timeout', 'TimeoutError')
    const abortErr = new DOMException('This operation was aborted', 'AbortError')
    expect(isDbUnavailableError(timeoutErr)).toBe(true)
    expect(isDbUnavailableError(abortErr)).toBe(true)
    // PostgrestBuilder stringifies caught fetch errors with empty code.
    expect(
      isDbUnavailableError({
        code: '',
        message: 'TimeoutError: The operation was aborted due to timeout'
      })
    ).toBe(true)
    expect(isDbUnavailableError({ code: '', message: 'TypeError: fetch failed' })).toBe(true)
    expect(isDbUnavailableError({ message: 'Bad Gateway' }, 502)).toBe(true)
    expect(isDbUnavailableError({ message: 'Service Unavailable' }, 503)).toBe(true)
    expect(isDbUnavailableError({ message: 'Gateway Timeout' }, 504)).toBe(true)
  })

  it('does NOT classify constraint, syntax, or generic application errors as unavailable', () => {
    expect(isDbUnavailableError({ code: 'PGRST116', message: '0 rows' })).toBe(false)
    expect(isDbUnavailableError({ code: '23505', message: 'duplicate key value' })).toBe(false)
    expect(isDbUnavailableError({ code: '23514', message: 'check violation' })).toBe(false)
    expect(isDbUnavailableError({ code: '42703', message: 'column does not exist' })).toBe(false)
    expect(isDbUnavailableError({ message: 'insert exploded' })).toBe(false)
    expect(isDbUnavailableError(null)).toBe(false)
  })
})

describe('dbUnavailableHeaders', () => {
  it('sets a numeric Retry-After header', () => {
    expect(dbUnavailableHeaders()).toEqual({
      'Retry-After': String(DB_UNAVAILABLE_RETRY_AFTER_SECONDS)
    })
    expect(dbUnavailableHeaders(15)).toEqual({ 'Retry-After': '15' })
  })
})

describe('createNoStoreFetch', () => {
  it('attaches cache:no-store and a bounded AbortSignal that aborts stalled requests', async () => {
    let capturedSignal: AbortSignal | null | undefined
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((_input, init) => {
      capturedSignal = init?.signal
      expect(init?.cache).toBe('no-store')
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(init.signal?.reason)
        })
      })
    })

    const timedFetch = createNoStoreFetch(25)
    await expect(timedFetch('https://example.supabase.co/rest/v1/user_devices')).rejects.toSatisfy(
      (err: unknown) => isDbUnavailableError(err)
    )
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(capturedSignal?.aborted).toBe(true)
  })
})
