import { describe, expect, it } from 'vitest'
import { sampleWrap, tokenOnlyWrap } from '../testWraps'
import { buildCard } from './cardModel'
import { countedText } from './useCardBuildIn'

const HOUR = 3_600_000
const day = (date: string, hours: number, tokens = 0) => ({ date, activeMs: hours * HOUR, tokens })

describe('buildCard', () => {
  it('leads with hours and finds the best month and weekday by time', () => {
    const base = sampleWrap()
    const card = buildCard({
      ...base,
      totals: { ...base.totals, activeMs: 30 * HOUR },
      daily: [day('2026-10-06', 4), day('2026-10-13', 5), day('2026-11-04', 8)]
    })
    expect(card.lead).toMatchObject({ label: 'Hours', value: '30' })
    const by = Object.fromEntries(card.stats.map((stat) => [stat.slot, stat.value]))
    expect(by.month).toBe('Oct')
    expect(by.weekday).toBe('Tue')
  })

  it('draws the days against the best one, once there is a week of them', () => {
    const daily = [0, 2, 4, 8, 0, 6, 1].map((hours, i) => day(`2026-10-0${i + 1}`, hours))
    expect(buildCard(sampleWrap({ daily })).days).toEqual([0, 0.25, 0.5, 1, 0, 0.75, 0.125])
    expect(buildCard(sampleWrap({ daily: daily.slice(0, 6) })).days).toEqual([])
  })

  it('never shows a zero for a short stretch of time', () => {
    const base = sampleWrap()
    const at = (activeMs: number) => buildCard({ ...base, totals: { ...base.totals, activeMs } }).lead
    expect(at(4.65 * HOUR)).toMatchObject({ label: 'Hours', value: '4.6' })
    expect(at(0.5 * HOUR)).toMatchObject({ label: 'Minutes', value: '30' })
  })

  it('shows the peak hour when there are no tokens', () => {
    const extra = buildCard(sampleWrap({ tokens: null, peakHour: 23 })).stats.at(-1)
    expect(extra).toMatchObject({ slot: 'extra', label: 'Peak hour', value: '11 PM' })
  })

  it('drops whatever has no data', () => {
    const card = buildCard(
      sampleWrap({ rank: null, longestStreak: null, tokens: null, peakHour: null, persona: null, topTools: [] })
    )
    expect(card).toMatchObject({ standing: null, streak: null, tools: null, stack: [], persona: null })
  })

  it('trades tools for the model and agent when only the CLI was used', () => {
    const card = buildCard({
      ...tokenOnlyWrap(),
      tokens: { total: 1_090_000_000, costUsd: null, topModel: 'claude-opus-4-5', topAgent: 'claude-code' }
    })
    expect(card.tools).toBeNull()
    expect(card.stack.map((item) => item.label)).toEqual(['Top model', 'Top agent'])
    expect(card.lead.label).toBe('Tokens')
    expect(card.stats.map((stat) => stat.label)).not.toContain('Tokens')
  })
})

describe('countedText', () => {
  it('keeps the shape of the number on the way up', () => {
    expect(countedText('1.24B', 0.5)).toBe('0.62B')
    expect(countedText('1,240', 0.5)).toBe('620')
    expect(countedText('11 PM', 1)).toBe('11 PM')
    expect(countedText('Tue', 0.2)).toBe('Tue')
  })
})
