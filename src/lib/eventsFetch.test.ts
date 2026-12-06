import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  applyEventKeysetCursor,
  buildEventKeysetOrFilter,
  ensureEventKeysetSelect,
  fetchAllEventPages,
  fetchAllEventPagesByCursor,
  formatEventCursorTimestamp,
  type EventKeysetCursor,
  type EventKeysetRow
} from './eventsFetch'

interface TestRow extends EventKeysetRow {
  id: number | string
  timestamp: string
  domain: string
}

/**
 * Compare ISO timestamps preserving full microsecond precision (as Postgres
 * timestamptz does), normalizing trailing +00:00/+00 to Z.
 */
function compareTimestamps(a: string, b: string): number {
  const normA = formatEventCursorTimestamp(a)
  const normB = formatEventCursorTimestamp(b)
  // Pad fractional seconds to 6 digits for lexicographical comparison of UTC ISO strings.
  const pad = (iso: string) =>
    iso.replace(/(\.\d+)?Z$/, (_, frac?: string) => {
      const digits = (frac ? frac.slice(1) : '').padEnd(6, '0')
      return `.${digits}Z`
    })
  return pad(normA).localeCompare(pad(normB))
}

function compareIds(a: number | string, b: number | string): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return String(a).localeCompare(String(b))
}

function sortLikePostgres(rows: TestRow[]): TestRow[] {
  return [...rows].sort((a, b) => {
    const tsDiff = compareTimestamps(a.timestamp, b.timestamp)
    if (tsDiff !== 0) return tsDiff
    return compareIds(a.id, b.id)
  })
}

/**
 * Simulates PostgREST executing:
 *   WHERE (timestamp >= gte) AND (timestamp > cursor.ts OR (timestamp = cursor.ts AND id > cursor.id))
 *   ORDER BY timestamp ASC, id ASC
 *   LIMIT pageSize
 */
function makePostgrestKeysetExecutor(dataset: TestRow[]) {
  const ordered = sortLikePostgres(dataset)
  const queries: Array<{ gte?: string; or?: string; limit?: number }> = []

  const buildPage = (cursor: EventKeysetCursor | null, pageSize: number) => {
    const recorded: { gte?: string; or?: string; limit?: number } = {}
    queries.push(recorded)

    const queryBuilder = {
      gte(_col: string, value: string) {
        recorded.gte = value
        return queryBuilder
      },
      or(filter: string) {
        recorded.or = filter
        return queryBuilder
      },
      limit(count: number) {
        recorded.limit = count
        const filtered = ordered.filter((row) => {
          if (recorded.gte && compareTimestamps(row.timestamp, recorded.gte) < 0) {
            return false
          }
          if (!recorded.or) return true
          const match = recorded.or.match(
            /^timestamp\.gt\.([^,]+),and\(timestamp\.eq\.([^,]+),id\.gt\.([^)]+)\)$/
          )
          if (!match || match[1] !== match[2]) {
            throw new Error(`Unexpected PostgREST .or() filter: ${recorded.or}`)
          }
          const cursorTs = match[1]
          const cursorId =
            typeof row.id === 'number' ? Number(match[3]) : match[3]
          const cmp = compareTimestamps(row.timestamp, cursorTs)
          return cmp > 0 || (cmp === 0 && compareIds(row.id, cursorId) > 0)
        })
        return Promise.resolve({ data: filtered.slice(0, count), error: null })
      }
    }

    return applyEventKeysetCursor(queryBuilder, cursor, pageSize)
  }

  return { ordered, queries, buildPage }
}

describe('formatEventCursorTimestamp & buildEventKeysetOrFilter', () => {
  it('normalizes +00:00 and Postgres space separators without truncating microseconds', () => {
    expect(formatEventCursorTimestamp('2026-12-06T10:00:00.123456+00:00')).toBe(
      '2026-12-06T10:00:00.123456Z'
    )
    expect(formatEventCursorTimestamp('2026-12-06 10:00:00.000789+00')).toBe(
      '2026-12-06T10:00:00.000789Z'
    )
    expect(formatEventCursorTimestamp('2026-12-06T10:00:00.500Z')).toBe(
      '2026-12-06T10:00:00.500Z'
    )
  })

  it('builds a valid PostgREST composite (timestamp, id) > cursor predicate', () => {
    expect(
      buildEventKeysetOrFilter({
        timestamp: '2026-12-06T10:00:00.123456+00:00',
        id: 42
      })
    ).toBe(
      'timestamp.gt.2026-12-06T10:00:00.123456Z,and(timestamp.eq.2026-12-06T10:00:00.123456Z,id.gt.42)'
    )
  })
})

describe('ensureEventKeysetSelect', () => {
  it('adds missing id and timestamp columns without duplicating existing ones', () => {
    expect(ensureEventKeysetSelect('active_ms, total_ms, visits, timestamp, domain')).toBe(
      'id, active_ms, total_ms, visits, timestamp, domain'
    )
    expect(ensureEventKeysetSelect('id, timestamp, domain, active_ms')).toBe(
      'id, timestamp, domain, active_ms'
    )
    expect(ensureEventKeysetSelect('domain, active_ms')).toBe(
      'id, timestamp, domain, active_ms'
    )
    expect(ensureEventKeysetSelect('*')).toBe('*')
  })
})

describe('fetchAllEventPagesByCursor', () => {
  it('returns identical rows and order to OFFSET pagination across ties and page boundaries', async () => {
    const dataset: TestRow[] = [
      // Tie at start
      { id: 10, timestamp: '2026-12-06T09:00:00.000+00:00', domain: 'chatgpt.com' },
      { id: 20, timestamp: '2026-12-06T09:00:00.000+00:00', domain: 'claude.ai' },
      // Tie straddling page boundary (pageSize = 3)
      { id: 30, timestamp: '2026-12-06T09:01:00.000+00:00', domain: 'cursor.com' },
      { id: 40, timestamp: '2026-12-06T09:01:00.000+00:00', domain: 'chatgpt.com' },
      { id: 50, timestamp: '2026-12-06T09:01:00.000+00:00', domain: 'claude.ai' },
      // Next timestamp has a SMALLER numeric id than the previous tie!
      { id: 5, timestamp: '2026-12-06T09:02:00.000+00:00', domain: 'perplexity.ai' },
      // Microsecond-adjacent timestamps
      { id: 99, timestamp: '2026-12-06T09:03:00.123456+00:00', domain: 'chatgpt.com' },
      { id: 1, timestamp: '2026-12-06T09:03:00.123457+00:00', domain: 'claude.ai' },
      // Trailing row
      { id: 100, timestamp: '2026-12-06T09:04:00.000+00:00', domain: 'cursor.com' }
    ]

    for (const pageSize of [1, 2, 3, 4, 5, 9, 10]) {
      const { ordered, queries, buildPage } = makePostgrestKeysetExecutor(dataset)
      const cursorResult = await fetchAllEventPagesByCursor(buildPage, { pageSize })
      const offsetResult = await fetchAllEventPages(
        (from, to) => Promise.resolve({ data: ordered.slice(from, to + 1), error: null }),
        { pageSize }
      )

      expect(cursorResult.error).toBeNull()
      expect(cursorResult.truncated).toBe(false)
      expect(cursorResult.rows).toEqual(offsetResult.rows)
      expect(cursorResult.rows).toEqual(ordered)
      // First page carries no cursor predicates; subsequent pages set both gte and or.
      expect(queries[0].gte).toBeUndefined()
      expect(queries[0].or).toBeUndefined()
      for (let i = 1; i < queries.length; i++) {
        expect(queries[i].gte).toBeTruthy()
        expect(queries[i].or).toContain(`timestamp.gt.${queries[i].gte}`)
      }
    }
  })

  it('handles an entire multi-page run of identical timestamps cleanly via id tie-break', async () => {
    const ts = '2026-12-06T12:00:00.000+00:00'
    const dataset: TestRow[] = Array.from({ length: 7 }, (_, i) => ({
      id: (i + 1) * 10,
      timestamp: ts,
      domain: `tool-${i}.ai`
    }))

    const { ordered, queries, buildPage } = makePostgrestKeysetExecutor(dataset)
    const result = await fetchAllEventPagesByCursor(buildPage, { pageSize: 2 })

    expect(result.error).toBeNull()
    expect(result.truncated).toBe(false)
    expect(result.rows).toEqual(ordered)
    expect(queries).toHaveLength(4)
  })

  it('handles exact page-size multiples (terminates on trailing empty page) and empty datasets', async () => {
    const empty = makePostgrestKeysetExecutor([])
    const emptyRes = await fetchAllEventPagesByCursor(empty.buildPage, { pageSize: 3 })
    expect(emptyRes).toEqual({ rows: [], error: null, truncated: false })
    expect(empty.queries).toHaveLength(1)

    const exactDataset: TestRow[] = Array.from({ length: 6 }, (_, i) => ({
      id: i + 1,
      timestamp: `2026-12-06T10:0${i}:00.000Z`,
      domain: 'chatgpt.com'
    }))
    const exact = makePostgrestKeysetExecutor(exactDataset)
    const exactRes = await fetchAllEventPagesByCursor(exact.buildPage, { pageSize: 3 })
    expect(exactRes.error).toBeNull()
    expect(exactRes.truncated).toBe(false)
    expect(exactRes.rows).toEqual(exact.ordered)
    expect(exact.queries).toHaveLength(3)
  })

  it('supports UUID string ids as tie-breakers', async () => {
    const ts = '2026-12-06T12:00:00.000Z'
    const dataset: TestRow[] = [
      { id: '00000000-0000-4000-8000-000000000001', timestamp: ts, domain: 'a.ai' },
      { id: '00000000-0000-4000-8000-000000000002', timestamp: ts, domain: 'b.ai' },
      { id: '00000000-0000-4000-8000-000000000003', timestamp: ts, domain: 'c.ai' }
    ]
    const { ordered, buildPage } = makePostgrestKeysetExecutor(dataset)
    const res = await fetchAllEventPagesByCursor(buildPage, { pageSize: 2 })
    expect(res.error).toBeNull()
    expect(res.rows).toEqual(ordered)
  })

  it('flags truncation when maxPages is exhausted', async () => {
    const dataset: TestRow[] = Array.from({ length: 10 }, (_, i) => ({
      id: i + 1,
      timestamp: `2026-12-06T10:${String(i).padStart(2, '0')}:00.000Z`,
      domain: 'chatgpt.com'
    }))
    const { buildPage } = makePostgrestKeysetExecutor(dataset)
    const res = await fetchAllEventPagesByCursor(buildPage, { pageSize: 3, maxPages: 2 })
    expect(res.error).toBeNull()
    expect(res.truncated).toBe(true)
    expect(res.rows).toHaveLength(6)
  })

  it('surfaces mid-pagination query errors with rows collected so far', async () => {
    let call = 0
    const res = await fetchAllEventPagesByCursor<TestRow>(
      () => {
        call += 1
        if (call === 2) {
          return Promise.resolve({ data: null, error: { message: 'statement timeout' } })
        }
        return Promise.resolve({
          data: [
            { id: 1, timestamp: '2026-12-06T10:00:00.000Z', domain: 'chatgpt.com' },
            { id: 2, timestamp: '2026-12-06T10:01:00.000Z', domain: 'claude.ai' }
          ],
          error: null
        })
      },
      { pageSize: 2 }
    )
    expect(res.error).toBe('statement timeout')
    expect(res.truncated).toBe(false)
    expect(res.rows).toHaveLength(2)
  })

  it('fails closed if a full page omits id/timestamp or repeats the same cursor', async () => {
    const missingId = await fetchAllEventPagesByCursor<EventKeysetRow>(
      () =>
        Promise.resolve({
          data: [{ timestamp: '2026-12-06T10:00:00.000Z' }],
          error: null
        }),
      { pageSize: 1 }
    )
    expect(missingId.error).toContain('missing timestamp or id')

    const stuckCursor = await fetchAllEventPagesByCursor<TestRow>(
      () =>
        Promise.resolve({
          data: [{ id: 1, timestamp: '2026-12-06T10:00:00.000Z', domain: 'chatgpt.com' }],
          error: null
        }),
      { pageSize: 1, maxPages: 5 }
    )
    expect(stuckCursor.error).toContain('cursor failed to advance')
    expect(stuckCursor.rows).toHaveLength(2)
  })
})

describe('migration 075_events_raw_twitter_user_timestamp_id_idx', () => {
  it('defines a single non-transactional CONCURRENTLY index with no destructive SQL', () => {
    const sql = readFileSync(
      join(process.cwd(), 'migrations/075_events_raw_twitter_user_timestamp_id_idx.sql'),
      'utf8'
    )
    const stripped = sql
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n')
      .trim()

    expect(stripped).toMatch(
      /^CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_events_raw_twitter_user_timestamp_id\s+ON public\.events_raw \(twitter_user_id, "timestamp", id\);$/
    )
    expect(stripped).not.toMatch(/\b(BEGIN|COMMIT|DROP|TRUNCATE|DELETE|UPDATE|GRANT|ALTER)\b/i)
    // Single statement so Supabase SQL Editor / psql runs outside an implicit transaction block.
    expect(stripped.split(';').filter((s) => s.trim().length > 0)).toHaveLength(1)
  })
})
