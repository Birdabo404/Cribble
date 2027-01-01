import type { NormalizedSession } from './sessions'

export const DEFAULT_SESSIONS_LIMIT = 8
export const MAX_SESSIONS_LIMIT = 50

export interface RecentSessionItem {
  tool: string
  domain: string
  startedAt: string
  endedAt: string
  wallMs: number
  activeMs: number
  focusPct: number | null
  source: 'rollup' | 'live'
}

export interface RecentSessionsPage {
  sessions: RecentSessionItem[]
  total: number
  nextCursor: string | null
}

interface SessionSortPosition {
  startMs: number
  domain: string
  endMs: number
  source: 'rollup' | 'live'
}

function compareNumberDesc(a: number, b: number): number {
  if (a === b) return 0
  return a > b ? -1 : 1
}

function compareStringDesc(a: string, b: string): number {
  if (a === b) return 0
  return a > b ? -1 : 1
}

/** Deterministic newest-first order using startedAt and tie discriminators. */
function compareSortPositionsDesc(
  a: SessionSortPosition,
  b: SessionSortPosition
): number {
  const startCmp = compareNumberDesc(a.startMs, b.startMs)
  if (startCmp !== 0) return startCmp

  const domainCmp = compareStringDesc(a.domain, b.domain)
  if (domainCmp !== 0) return domainCmp

  const endCmp = compareNumberDesc(a.endMs, b.endMs)
  if (endCmp !== 0) return endCmp

  return compareStringDesc(a.source, b.source)
}

export function parseSessionsLimit(raw: string | null | undefined): number {
  if (raw === null || raw === undefined || raw === '') return DEFAULT_SESSIONS_LIMIT
  const value = Number(raw)
  if (!Number.isFinite(value) || value < 1) return DEFAULT_SESSIONS_LIMIT
  const floored = Math.floor(value)
  return Math.min(MAX_SESSIONS_LIMIT, Math.max(1, floored))
}

export function encodeRecentSessionCursor(position: {
  startMs: number
  domain: string
  endMs: number
  source: 'rollup' | 'live'
}): string {
  const payload = {
    startedAt: new Date(position.startMs).toISOString(),
    startMs: position.startMs,
    domain: position.domain,
    endMs: position.endMs,
    source: position.source
  }
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
}

export function decodeRecentSessionCursor(
  raw: string | null | undefined
): SessionSortPosition | null {
  if (!raw || !/^[A-Za-z0-9_-]+$/.test(raw)) return null
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as {
      startMs?: unknown
      domain?: unknown
      endMs?: unknown
      source?: unknown
    }
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      typeof parsed.startMs !== 'number' ||
      !Number.isFinite(parsed.startMs) ||
      typeof parsed.domain !== 'string' ||
      typeof parsed.endMs !== 'number' ||
      !Number.isFinite(parsed.endMs) ||
      (parsed.source !== 'rollup' && parsed.source !== 'live')
    ) {
      return null
    }
    return {
      startMs: parsed.startMs,
      domain: parsed.domain,
      endMs: parsed.endMs,
      source: parsed.source
    }
  } catch {
    return null
  }
}

function focusPctForSession(session: NormalizedSession): number | null {
  if (!(session.wallMs > 0)) return null
  const pct = (session.activeMs / session.wallMs) * 100
  if (!Number.isFinite(pct)) return null
  return Math.round(pct * 100) / 100
}

export function toRecentSessionItem(session: NormalizedSession): RecentSessionItem {
  return {
    tool: session.tool,
    domain: session.domain,
    startedAt: new Date(session.startMs).toISOString(),
    endedAt: new Date(session.endMs).toISOString(),
    wallMs: session.wallMs,
    activeMs: session.activeMs,
    focusPct: focusPctForSession(session),
    source: session.source
  }
}

/** Paginate an already range-scoped merged session list newest first. */
export function paginateRecentSessions(input: {
  sessions: NormalizedSession[]
  limit: number
  cursor?: string | null
}): RecentSessionsPage {
  const limit = Math.min(MAX_SESSIONS_LIMIT, Math.max(1, Math.floor(input.limit)))
  const sorted = input.sessions
    .map((session) => ({
      session,
      position: {
        startMs: session.startMs,
        domain: session.domain,
        endMs: session.endMs,
        source: session.source
      } satisfies SessionSortPosition
    }))
    .sort((a, b) => compareSortPositionsDesc(a.position, b.position))

  const cursorPosition = decodeRecentSessionCursor(input.cursor)
  let startIndex = 0
  if (cursorPosition) {
    const found = sorted.findIndex(
      (entry) => compareSortPositionsDesc(entry.position, cursorPosition) > 0
    )
    startIndex = found === -1 ? sorted.length : found
  }

  const endIndex = Math.min(sorted.length, startIndex + limit)
  const pageSlice = sorted.slice(startIndex, endIndex)
  const lastEntry = pageSlice.length > 0 ? pageSlice[pageSlice.length - 1] : null
  const hasMore = pageSlice.length > 0 && endIndex < sorted.length

  return {
    sessions: pageSlice.map((entry) => toRecentSessionItem(entry.session)),
    total: sorted.length,
    nextCursor: hasMore && lastEntry ? encodeRecentSessionCursor(lastEntry.position) : null
  }
}
