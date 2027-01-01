import { describe, expect, it } from 'vitest'
import {
  DAILY_CSV_HEADER_ROW,
  buildDailyUsageCsv,
  encodeCsvCell,
  type DailyCsvRowValues
} from './csv'

function parseCsvLine(line: string): string[] {
  const out: string[] = []
  let cell = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cell += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        cell += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      out.push(cell)
      cell = ''
    } else {
      cell += ch
    }
  }
  out.push(cell)
  return out
}

describe('dashboard CSV export encoding', () => {
  it('has the exact nine-column header row', () => {
    expect(DAILY_CSV_HEADER_ROW).toBe(
      'date,active_minutes,visits,score,sessions,focus_pct,top_tool,tokens,estimated_cost_usd'
    )
  })

  it('escapes formula triggers with a leading single quote and quotes fields', () => {
    expect(encodeCsvCell('=SUM(1,2)')).toBe(`"'=SUM(1,2)"`)
    expect(encodeCsvCell('+cmd')).toBe(`"'+cmd"`)
    expect(encodeCsvCell('-cmd')).toBe(`"'-cmd"`)
    expect(encodeCsvCell('@user')).toBe(`"'@user"`)
    expect(encodeCsvCell('plain,comma "quoted"')).toBe(`"plain,comma ""quoted"""`)
    expect(encodeCsvCell(0)).toBe('"0"')
  })

  it('builds one row per day, quotes every data cell, and leaves CLI cells empty when absent', () => {
    const rows: DailyCsvRowValues[] = [
      {
        date: '2027-01-01',
        activeMinutes: 12.5,
        visits: 3,
        score: 120,
        sessions: 2,
        focusPct: 50,
        topTool: '=evil',
        tokens: null,
        estimatedCostUsd: null
      },
      {
        date: '2027-01-02',
        activeMinutes: 0,
        visits: 0,
        score: 0,
        sessions: 0,
        focusPct: 0,
        topTool: '',
        tokens: 1_234,
        estimatedCostUsd: 1.5
      }
    ]
    const csv = buildDailyUsageCsv(rows)
    const lines = csv.split('\n')
    expect(lines).toHaveLength(3)
    expect(lines[0]).toBe(DAILY_CSV_HEADER_ROW)

    const first = parseCsvLine(lines[1])
    expect(first).toEqual([
      '2027-01-01',
      '12.5',
      '3',
      '120',
      '2',
      '50',
      "'=evil",
      '',
      ''
    ])

    const second = parseCsvLine(lines[2])
    expect(second[7]).toBe('1234')
    expect(second[8]).toBe('1.5')
  })
})
