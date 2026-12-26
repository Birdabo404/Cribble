import type { SupabaseClient } from '@supabase/supabase-js'

// An in-memory stand-in for the Supabase client that holds the sign-in
// tables to the unique constraints of the real schema. Tests assert on the
// rows a route leaves behind, so a duplicate or hijacked account shows up as
// one instead of hiding behind a mocked reply.

type Row = Record<string, unknown>
type Result = { data: Row[]; error: { code: string; message: string } | null }

export interface MemoryWrite {
  table: string
  op: 'insert' | 'update' | 'upsert'
  values: Row
}

/** One function per unique index: the row's key, or null outside the index. */
const UNIQUE_INDEXES: Record<string, ((row: Row) => string | null)[]> = {
  users: [
    (row) => String(row.twitter_id),
    (row) =>
      String(row.twitter_id).startsWith('google:')
        ? String(row.twitter_username).toLowerCase()
        : null
  ],
  user_identities: [(row) => `${row.provider}:${row.provider_user_id}`]
}

function likeToRegExp(pattern: string): RegExp {
  const source = pattern.replace(/\\(.)|[^\\]/g, (token, escaped?: string) => {
    if (token === '%') return '.*'
    if (token === '_') return '.'
    return (escaped ?? token).replace(/[^A-Za-z0-9]/, '\\$&')
  })
  return new RegExp(`^${source}$`, 'i')
}

export function createMemoryDb() {
  let nextId = 0

  const db = {
    tables: {} as Record<string, Row[]>,
    writes: [] as MemoryWrite[],
    /** Tables that answer every read, or every write, with an error. */
    failReads: new Set<string>(),
    failWrites: new Set<string>(),
    /** Runs once, just before the next account is inserted: a rival request. */
    beforeUserInsert: null as (() => void) | null,
    redeem: { data: null as number | null, error: null as { message: string } | null },
    redeemed: [] as string[],
    client: { from: query, rpc: redeemInvite } as unknown as SupabaseClient,

    reset() {
      nextId = 501
      db.tables = { users: [], user_identities: [], user_sessions: [], invite_redemptions: [] }
      db.writes = []
      db.failReads.clear()
      db.failWrites.clear()
      db.beforeUserInsert = null
      db.redeem = { data: null, error: null }
      db.redeemed = []
    }
  }

  async function redeemInvite(_name: string, args: { p_code: string }) {
    db.redeemed.push(args.p_code)
    return db.redeem
  }

  function rowsIn(table: string): Row[] {
    return (db.tables[table] ??= [])
  }

  function apply({ table, op, values }: MemoryWrite, matches: (row: Row) => boolean): Result {
    if (op === 'update') {
      const rows = rowsIn(table).filter(matches)
      for (const row of rows) Object.assign(row, values)
      return { data: rows, error: null }
    }
    const taken = rowsIn(table).find((row) =>
      (UNIQUE_INDEXES[table] ?? []).some((keyOf) => {
        const key = keyOf(values)
        return key !== null && keyOf(row) === key
      })
    )
    if (taken && op === 'insert') {
      return { data: [], error: { code: '23505', message: 'duplicate key value' } }
    }
    if (taken) return { data: [Object.assign(taken, values)], error: null }
    const row = { id: nextId++, ...values }
    rowsIn(table).push(row)
    return { data: [row], error: null }
  }

  function query(table: string) {
    const filters: ((row: Row) => boolean)[] = []
    const matches = (row: Row) => filters.every((filter) => filter(row))
    let write: MemoryWrite | null = null
    let order: { column: string; direction: number } | null = null
    let max = Infinity

    const run = async (): Promise<Result> => {
      if (write) {
        if (table === 'users' && write.op === 'insert') {
          const rival = db.beforeUserInsert
          db.beforeUserInsert = null
          rival?.()
        }
        db.writes.push(write)
      }
      if ((write ? db.failWrites : db.failReads).has(table)) {
        return { data: [], error: { code: '57014', message: 'statement timeout' } }
      }
      const { data, error } = write
        ? apply(write, matches)
        : { data: rowsIn(table).filter(matches), error: null }
      const by = order
      if (by) {
        data.sort(
          (a, b) => String(a[by.column]).localeCompare(String(b[by.column])) * by.direction
        )
      }
      return { data: data.slice(0, max).map((row) => ({ ...row })), error }
    }

    const filter = (test: (row: Row) => boolean) => {
      filters.push(test)
      return builder
    }
    const record = (op: MemoryWrite['op']) => (values: Row) => {
      write = { table, op, values }
      return builder
    }
    const oneRow = (orNone: boolean) => async () => {
      const { data, error } = await run()
      if (!error && (data.length > 1 || (data.length === 0 && !orNone))) {
        return { data: null, error: { code: 'PGRST116', message: `${data.length} rows` } }
      }
      return { data: data[0] ?? null, error }
    }

    const builder = {
      select: () => builder,
      insert: record('insert'),
      update: record('update'),
      upsert: record('upsert'),
      eq: (column: string, value: unknown) => filter((row) => row[column] === value),
      in: (column: string, values: unknown[]) => filter((row) => values.includes(row[column])),
      ilike: (column: string, pattern: string) =>
        filter((row) => likeToRegExp(pattern).test(String(row[column] ?? ''))),
      order: (column: string, { ascending = true }: { ascending?: boolean } = {}) => {
        order = { column, direction: ascending ? 1 : -1 }
        return builder
      },
      limit: (count: number) => {
        max = count
        return builder
      },
      maybeSingle: oneRow(true),
      single: oneRow(false),
      then: (resolve: (result: Result) => unknown) => run().then(resolve)
    }
    return builder
  }

  db.reset()
  return db
}
