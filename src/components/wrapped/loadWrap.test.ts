import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadWrap, type WrapSource } from './loadWrap'
import { sampleWrap } from './testWraps'

const own: WrapSource = { kind: 'own' }
const other: WrapSource = { kind: 'public', username: 'birdabo' }
const signal = new AbortController().signal

const respond = (status: number, body: unknown = {}) => {
  const fetchMock = vi.fn(async (_: string) => new Response(JSON.stringify(body), { status }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('loadWrap in production', () => {
  const load = (source: WrapSource, search = '') => {
    vi.stubEnv('NODE_ENV', 'production')
    return loadWrap(source, search, signal)
  }

  it('returns the wrap, from the right address', async () => {
    const fetchMock = respond(200, sampleWrap())
    expect(await load(other)).toEqual({ status: 'ready', data: sampleWrap() })
    expect(fetchMock.mock.calls[0][0]).toBe('/api/wrapped/2026/birdabo')
    await load(own)
    expect(fetchMock.mock.calls[1][0]).toBe('/api/wrapped/2026')
  })

  it('asks for a sign in on your own page only', async () => {
    respond(401)
    expect(await load(own)).toEqual({ status: 'signed-out' })
    expect(await load(other)).toEqual({ status: 'error' })
  })

  it('reports a missing or private wrap as not found', async () => {
    respond(404)
    expect(await load(other)).toEqual({ status: 'not-found' })
  })

  it('does not send a handle that cannot exist', async () => {
    const fetchMock = respond(200, sampleWrap())
    expect(await load({ kind: 'public', username: 'a/b' })).toEqual({ status: 'not-found' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('treats failures and foreign payloads as errors', async () => {
    respond(500)
    expect(await load(own)).toEqual({ status: 'error' })
    respond(200, { version: 2 })
    expect(await load(own)).toEqual({ status: 'error' })
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')))
    expect(await load(own)).toEqual({ status: 'error' })
  })

  it('never serves a fixture, even when asked', async () => {
    respond(401)
    expect(await load(own, '?fixture=heavy')).toEqual({ status: 'signed-out' })
  })
})

describe('loadWrap in development', () => {
  it('previews the asked-for fixture, or a sample when the API is missing', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    const fetchMock = respond(404)
    const picked = await loadWrap(own, '?fixture=cli', signal)
    expect(picked).toMatchObject({ status: 'ready', data: { totals: { activeMs: 0 } } })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(await loadWrap(other, '', signal)).toMatchObject({ status: 'ready' })
  })
})
