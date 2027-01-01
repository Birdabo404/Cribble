import type { SupabaseClient } from '@supabase/supabase-js'

export type FixtureRow = Record<string, unknown>

export interface QueryRecord {
  table: string
  op: string
  column: string
  value: unknown
}

export interface FixtureState {
  tables: Record<string, FixtureRow[]>
  failTables: Set<string>
  calls: QueryRecord[]
}

const TIME_COLUMNS = new Set(['timestamp', 'started_at', 'ended_at'])

function compareColumn(col: string, left: unknown, right: unknown): number {
  if (TIME_COLUMNS.has(col)) {
    const l = Date.parse(String(left ?? ''))
    const r = Date.parse(String(right ?? ''))
    if (Number.isFinite(l) && Number.isFinite(r) && l !== r) return l < r ? -1 : 1
    if (Number.isFinite(l) && Number.isFinite(r)) return 0
  }
  const ls = String(left ?? '')
  const rs = String(right ?? '')
  return ls < rs ? -1 : ls > rs ? 1 : 0
}

export function createSupabaseFixture(): {
  state: FixtureState
  supabase: SupabaseClient
} {
  const state: FixtureState = {
    tables: {},
    failTables: new Set<string>(),
    calls: []
  }

  function from(table: string) {
    const predicates: Array<(row: FixtureRow) => boolean> = []
    const orders: Array<{ column: string; ascending: boolean }> = []
    let selectColumns: string | null = null
    let limitCount: number | null = null
    let rangeBounds: [number, number] | null = null
    let maybeSingleFlag = false

    const builder: Record<string, unknown> = {
      select: (columns?: string) => {
        selectColumns = columns ?? null
        state.calls.push({ table, op: 'select', column: '*', value: columns ?? '' })
        return builder
      },
      eq: (column: string, value: unknown) => {
        state.calls.push({ table, op: 'eq', column, value })
        predicates.push((row) => row[column] === value)
        return builder
      },
      lte: (column: string, value: unknown) => {
        predicates.push((row) => compareColumn(column, row[column], value) <= 0)
        return builder
      },
      lt: (column: string, value: unknown) => {
        predicates.push((row) => compareColumn(column, row[column], value) < 0)
        return builder
      },
      gte: (column: string, value: unknown) => {
        predicates.push((row) => compareColumn(column, row[column], value) >= 0)
        return builder
      },
      not: (column: string, op: string, value: unknown) => {
        if (op === 'is' && value === null) {
          predicates.push((row) => row[column] !== null && row[column] !== undefined)
        }
        return builder
      },
      order: (column: string, opts?: { ascending?: boolean }) => {
        orders.push({ column, ascending: opts?.ascending !== false })
        return builder
      },
      limit: (count: number) => {
        limitCount = count
        return builder
      },
      range: (fromIdx: number, toIdx: number) => {
        rangeBounds = [fromIdx, toIdx]
        return builder
      },
      or: (filterExpr: string) => {
        const match = filterExpr.match(
          /^timestamp\.gt\.([^,]+),and\(timestamp\.eq\.([^,]+),id\.gt\.([^)]+)\)$/
        )
        if (match) {
          const [, gtTs, , gtId] = match
          const gtTime = Date.parse(gtTs)
          const gtNumId = Number(gtId)
          predicates.push((row) => {
            const rowTime = Date.parse(String(row.timestamp))
            if (rowTime !== gtTime) return rowTime > gtTime
            return Number(row.id) > gtNumId
          })
        }
        return builder
      },
      maybeSingle: async () => {
        maybeSingleFlag = true
        const result = execute()
        if (result.error) return result
        const data = result.data as FixtureRow[]
        return { data: data[0] ?? null, error: null }
      },
      then: (
        onFulfilled?: ((value: { data: unknown; error: unknown }) => unknown) | null,
        onRejected?: ((reason: unknown) => unknown) | null
      ) => Promise.resolve(execute()).then(onFulfilled ?? undefined, onRejected ?? undefined)
    }

    function execute(): { data: unknown; error: { message: string } | null } {
      if (state.failTables.has(table)) {
        return { data: null, error: { message: `${table} simulated failure` } }
      }
      let rows = (state.tables[table] ?? []).filter((row) =>
        predicates.every((predicate) => predicate(row))
      )

      if (orders.length > 0) {
        rows = [...rows].sort((a, b) => {
          for (const ord of orders) {
            const cmp = compareColumn(ord.column, a[ord.column], b[ord.column])
            if (cmp !== 0) return ord.ascending ? cmp : -cmp
          }
          return Number(a.id ?? 0) - Number(b.id ?? 0)
        })
      }

      let sliced = rows
      if (rangeBounds) sliced = sliced.slice(rangeBounds[0], rangeBounds[1] + 1)
      else if (limitCount !== null) sliced = sliced.slice(0, limitCount)
      if (maybeSingleFlag) sliced = sliced.slice(0, 1)

      const projected =
        selectColumns && !selectColumns.includes(' ')
          ? sliced.map((row) =>
              Object.fromEntries(
                selectColumns!.split(',').map((column) => {
                  const key = column.trim()
                  return [key, row[key]]
                })
              )
            )
          : selectColumns
            ? sliced.map((row) => {
                const keys = selectColumns!.split(',').map((key) => key.trim())
                return Object.fromEntries(keys.map((key) => [key, row[key]]))
              })
            : sliced.map((row) => ({ ...row }))

      return { data: projected, error: null }
    }

    return builder
  }

  return {
    state,
    supabase: { from: (table: string) => from(table) } as unknown as SupabaseClient
  }
}
