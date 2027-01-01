export const DAILY_CSV_HEADER_COLUMNS = [
  'date',
  'active_minutes',
  'visits',
  'score',
  'sessions',
  'focus_pct',
  'top_tool',
  'tokens',
  'estimated_cost_usd'
] as const

export const DAILY_CSV_HEADER_ROW = DAILY_CSV_HEADER_COLUMNS.join(',')

export interface DailyCsvRowValues {
  date: string
  activeMinutes: number
  visits: number
  score: number
  sessions: number
  focusPct: number
  topTool: string
  tokens: number | null
  estimatedCostUsd: number | null
}

/**
 * Quote one CSV field so embedded commas, quotes and newlines cannot break the
 * row shape. Text cells that begin with an Excel/Sheets formula trigger (=, +,
 * -, @) get a leading single quote so spreadsheet software treats them as text
 * rather than formulas.
 */
export function encodeCsvCell(value: string | number) : string {
  let text: string
  if (typeof value === 'number') {
    text = String(Number.isFinite(value) ? value : 0)
  } else {
    text = value
    if (
      text.startsWith('=') ||
      text.startsWith('+') ||
      text.startsWith('-') ||
      text.startsWith('@')
    ) {
      text = `'${text}`
    }
  }
  return `"${text.replace(/"/g, '""')}"`
}

export function buildDailyUsageCsv(rows: readonly DailyCsvRowValues[]): string {
  const lines = [DAILY_CSV_HEADER_ROW]
  for (const row of rows) {
    lines.push(
      [
        encodeCsvCell(row.date),
        encodeCsvCell(row.activeMinutes),
        encodeCsvCell(row.visits),
        encodeCsvCell(row.score),
        encodeCsvCell(row.sessions),
        encodeCsvCell(row.focusPct),
        encodeCsvCell(row.topTool),
        row.tokens === null ? encodeCsvCell('') : encodeCsvCell(row.tokens),
        row.estimatedCostUsd === null
          ? encodeCsvCell('')
          : encodeCsvCell(row.estimatedCostUsd)
      ].join(',')
    )
  }
  return lines.join('\n')
}
