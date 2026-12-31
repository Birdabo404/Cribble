// Reads a wrap from the data API and turns every outcome into one state.

import { devFixture, parseFixtureId } from '@/lib/wrapped/fixture'
import type { WrapData } from '@/lib/wrapped/types'

export type WrapSource = { kind: 'own' } | { kind: 'public'; username: string }

export type WrapLoad =
  | { status: 'ready'; data: WrapData }
  | { status: 'signed-out' }
  | { status: 'not-found' }
  | { status: 'error' }

/** Mirrors the handle rule the public profile and wrap APIs apply. */
export const WRAP_USERNAME_RE = /^[A-Za-z0-9_.-]{1,40}$/

export const wrapApiPath = (source: WrapSource) =>
  source.kind === 'own'
    ? '/api/wrapped/2026'
    : `/api/wrapped/2026/${encodeURIComponent(source.username)}`

/** Enough of a check to refuse an error page or another version's payload. */
export function isWrapData(value: unknown): value is WrapData {
  if (typeof value !== 'object' || value === null) return false
  const wrap = value as Partial<WrapData>
  return (
    wrap.version === 1 &&
    typeof wrap.user?.username === 'string' &&
    typeof wrap.totals?.activeMs === 'number' &&
    typeof wrap.range === 'object' &&
    Array.isArray(wrap.topTools) &&
    Array.isArray(wrap.daily) &&
    typeof wrap.empty === 'boolean'
  )
}

async function request(source: WrapSource, signal: AbortSignal): Promise<WrapLoad> {
  if (source.kind === 'public' && !WRAP_USERNAME_RE.test(source.username)) {
    return { status: 'not-found' }
  }
  const response = await fetch(wrapApiPath(source), { credentials: 'include', signal })
  if (response.status === 401 && source.kind === 'own') return { status: 'signed-out' }
  // Your own wrap always exists; a 404 there is a server problem.
  if (response.status === 404 && source.kind === 'public') return { status: 'not-found' }
  if (!response.ok) return { status: 'error' }
  const body: unknown = await response.json()
  return isWrapData(body) ? { status: 'ready', data: body } : { status: 'error' }
}

export async function loadWrap(
  source: WrapSource,
  search: string,
  signal: AbortSignal
): Promise<WrapLoad> {
  // Development only: devFixture() is null everywhere else.
  const picked = parseFixtureId(new URLSearchParams(search).get('fixture'))
  const chosen = picked && devFixture(picked)
  if (chosen) return { status: 'ready', data: chosen }

  let result: WrapLoad
  try {
    result = await request(source, signal)
  } catch (error) {
    if (signal.aborted) throw error
    result = { status: 'error' }
  }
  if (result.status !== 'ready') {
    const sample = devFixture('heavy')
    if (sample) return { status: 'ready', data: sample }
  }
  return result
}
