// Paginated reads for events_raw and large aggregate tables.
//
// Supabase (PostgREST) silently caps any single select at max-rows (1000 on
// hosted projects). Every score/stat computation that reads a user's full
// event history must therefore page through bounded windows.
//
// events_raw callers use keyset/cursor pagination on (timestamp, id) via
// fetchAllEventPagesByCursor so Postgres can seek directly in the composite
// index (twitter_user_id, "timestamp", id) with zero OFFSET scans or sorts.
// Non-events_raw tables without a (timestamp, id) key (e.g. daily_tool_aggregates)
// continue to use fetchAllEventPages.

export const EVENTS_PAGE_SIZE = 1000

/** 100 pages x 1000 rows = 100k events (~a year of heavy use post-coalescing). */
export const MAX_EVENT_PAGES = 100

type PageResult<T> = {
  data: T[] | null
  error: { message: string } | null
}

export type FetchAllPagesResult<T> = {
  rows: T[]
  error: string | null
  /** True when maxPages was exhausted before the last page was reached. */
  truncated: boolean
}

export interface EventKeysetRow {
  id?: number | string | null
  timestamp?: string | null
}

export interface EventKeysetCursor {
  timestamp: string
  id: number | string
}

export interface EventKeysetFilterableQuery<TResult = unknown> {
  gte(column: string, value: string): this
  or(filters: string): this
  limit(count: number): TResult
}

/**
 * Normalize a PostgREST/Postgres timestamp string for use in PostgREST filter
 * expressions without losing sub-millisecond (microsecond) precision.
 */
export function formatEventCursorTimestamp(raw: string): string {
  return raw
    .trim()
    .replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})/, '$1T$2')
    .replace(/\+00(?::00)?$/, 'Z')
}

/**
 * PostgREST `.or()` filter for strict ascending tuple comparison:
 *   (timestamp, id) > (cursor.timestamp, cursor.id)
 *
 * Pair this with `.gte('timestamp', formatEventCursorTimestamp(cursor.timestamp))`
 * so Postgres can push the leading timestamp lower bound into the composite
 * B-tree index Cond instead of scanning from the start of the user's rows.
 */
export function buildEventKeysetOrFilter(cursor: EventKeysetCursor): string {
  const ts = formatEventCursorTimestamp(cursor.timestamp)
  return `timestamp.gt.${ts},and(timestamp.eq.${ts},id.gt.${cursor.id})`
}

/**
 * Apply the keyset cursor predicate and page limit to an ordered events_raw
 * query (`ORDER BY timestamp ASC, id ASC`).
 */
export function applyEventKeysetCursor<TResult>(
  query: EventKeysetFilterableQuery<TResult>,
  cursor: EventKeysetCursor | null,
  pageSize: number
): TResult {
  let scoped = query
  if (cursor) {
    const ts = formatEventCursorTimestamp(cursor.timestamp)
    scoped = scoped.gte('timestamp', ts).or(buildEventKeysetOrFilter(cursor))
  }
  return scoped.limit(pageSize)
}

/** Ensure `id` and `timestamp` are present in a comma-separated select list. */
export function ensureEventKeysetSelect(select: string): string {
  const trimmed = select.trim()
  if (trimmed === '*' || trimmed.split(',').some((part) => part.trim() === '*')) {
    return select
  }
  const cols = trimmed
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
  const present = new Set(cols)
  const missing: string[] = []
  if (!present.has('id')) missing.push('id')
  if (!present.has('timestamp')) missing.push('timestamp')
  return missing.length > 0 ? [...missing, ...cols].join(', ') : select
}

export async function fetchAllEventPagesByCursor<T extends EventKeysetRow>(
  buildPageQuery: (
    cursor: EventKeysetCursor | null,
    pageSize: number
  ) => PromiseLike<PageResult<T>>,
  options?: { pageSize?: number; maxPages?: number }
): Promise<FetchAllPagesResult<T>> {
  const pageSize = options?.pageSize ?? EVENTS_PAGE_SIZE
  const maxPages = options?.maxPages ?? MAX_EVENT_PAGES
  const rows: T[] = []
  let cursor: EventKeysetCursor | null = null

  for (let page = 0; page < maxPages; page++) {
    const { data, error } = await buildPageQuery(cursor, pageSize)
    if (error) {
      return { rows, error: error.message, truncated: false }
    }
    const batch = data || []
    rows.push(...batch)
    if (batch.length < pageSize) {
      return { rows, error: null, truncated: false }
    }

    const last = batch[batch.length - 1]
    if (
      !last ||
      typeof last.timestamp !== 'string' ||
      last.timestamp.trim() === '' ||
      last.id === null ||
      last.id === undefined ||
      last.id === ''
    ) {
      return {
        rows,
        error: 'Keyset pagination row missing timestamp or id cursor field',
        truncated: false
      }
    }

    const nextCursor: EventKeysetCursor = {
      timestamp: formatEventCursorTimestamp(last.timestamp),
      id: last.id
    }
    if (
      cursor &&
      nextCursor.timestamp === cursor.timestamp &&
      String(nextCursor.id) === String(cursor.id)
    ) {
      return {
        rows,
        error: 'Keyset pagination cursor failed to advance',
        truncated: false
      }
    }
    cursor = nextCursor
  }

  return { rows, error: null, truncated: true }
}

export async function fetchAllEventPages<T>(
  buildPageQuery: (from: number, to: number) => PromiseLike<PageResult<T>>,
  options?: { pageSize?: number; maxPages?: number }
): Promise<FetchAllPagesResult<T>> {
  const pageSize = options?.pageSize ?? EVENTS_PAGE_SIZE
  const maxPages = options?.maxPages ?? MAX_EVENT_PAGES
  const rows: T[] = []

  for (let page = 0; page < maxPages; page++) {
    const from = page * pageSize
    const { data, error } = await buildPageQuery(from, from + pageSize - 1)
    if (error) {
      return { rows, error: error.message, truncated: false }
    }
    const batch = data || []
    rows.push(...batch)
    if (batch.length < pageSize) {
      return { rows, error: null, truncated: false }
    }
  }

  return { rows, error: null, truncated: true }
}
