// What a wrap puts on its share card. A stat with nothing behind it is
// simply absent; the layout closes the gap.

import { formatNumber } from '@/components/dashboard-v2/format'
import { tokenAgentLabel, tokenModelLabel } from '@/lib/tokenLeaderboard'
import type { WrapData, WrapDay } from '@/lib/wrapped/types'
import { compactTokens, hourLabel, percent, roundDuration, sinceLabel, standing } from '../format'
import { PERSONA_COPY } from '../persona'
import { isTokenOnly } from '../slides'

export interface CardStat {
  slot: 'lead' | 'streak' | 'month' | 'weekday' | 'extra'
  label: string
  value: string
  note: string | null
}

export interface CardModel {
  user: WrapData['user']
  standing: string | null
  /** The big tile. */
  lead: CardStat
  /** Per month since tracking began, as a share of the best one. */
  months: Array<{ name: string; share: number }>
  streak: (CardStat & { days: number }) | null
  stats: CardStat[]
  tools: { top: string; items: Array<{ name: string; share: number; text: string }>; rest: number } | null
  /** Stands in for the tools when only the CLI was used. */
  stack: Array<{ label: string; value: string }>
  persona: string | null
  /** One per tracked day: 0 is quiet, 1 is the best day. Empty in week one. */
  days: number[]
}

/** A heatmap of less than a week is a few huge blocks. */
const FEWEST_DAYS = 7

const formatter = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' })
const MONTH = formatter({ month: 'short' })
const WEEKDAY = formatter({ weekday: 'short' })
const nameOf = (format: Intl.DateTimeFormat, date: string) =>
  format.format(new Date(`${date}T00:00:00Z`))

function totalsBy(daily: WrapDay[], format: Intl.DateTimeFormat, read: (day: WrapDay) => number) {
  const totals = new Map<string, number>()
  for (const day of daily) {
    const name = nameOf(format, day.date)
    totals.set(name, (totals.get(name) ?? 0) + read(day))
  }
  return [...totals].map(([name, total]) => ({ name, total }))
}

const best = (totals: Array<{ name: string; total: number }>) =>
  totals.reduce<{ name: string; total: number } | null>(
    (top, entry) => (entry.total > (top?.total ?? 0) ? entry : top),
    null
  )

function hours(ms: number): Pick<CardStat, 'label' | 'value'> {
  const total = ms / 3_600_000
  if (total < 1) return { label: 'Minutes', value: String(Math.max(1, Math.floor(ms / 60_000))) }
  return {
    label: 'Hours',
    value: total < 10 ? String(Math.floor(total * 10) / 10) : formatNumber(Math.floor(total))
  }
}

export function buildCard(data: WrapData): CardModel {
  const { totals, daily, tokens, longestStreak, peakHour, topTools, persona, rank } = data
  const tokenOnly = isTokenOnly(data)
  const burned = tokens && tokens.total > 0 ? tokens : null
  const read = (day: WrapDay) => (tokenOnly ? day.tokens : day.activeMs)
  const amount = (total: number) =>
    tokenOnly ? `${compactTokens(total)} tokens` : roundDuration(total)

  const activeDays = {
    label: totals.activeDays === 1 ? 'Active day' : 'Active days',
    value: formatNumber(totals.activeDays)
  }
  const tokenStat = burned && { label: 'Tokens', value: compactTokens(burned.total) }
  const lead = !tokenOnly ? hours(totals.activeMs) : (tokenStat ?? activeDays)

  const byMonth = totalsBy(daily, MONTH, read)
  const topMonth = best(byMonth)
  const topWeekday = best(totalsBy(daily, WEEKDAY, read))

  const stats: CardStat[] = []
  if (topMonth) {
    stats.push({ slot: 'month', label: 'Best month', value: topMonth.name, note: amount(topMonth.total) })
  }
  if (topWeekday) {
    stats.push({ slot: 'weekday', label: 'Best day', value: topWeekday.name, note: amount(topWeekday.total) })
  }
  if (tokenStat && !tokenOnly) {
    stats.push({ slot: 'extra', ...tokenStat, note: 'burned' })
  } else if (peakHour !== null) {
    const { value, unit = '' } = hourLabel(peakHour)
    stats.push({ slot: 'extra', label: 'Peak hour', value: `${value} ${unit.toUpperCase()}`, note: null })
  } else if (lead !== activeDays) {
    stats.push({ slot: 'extra', ...activeDays, note: null })
  }

  const tools = topTools.slice(0, 5)
  const model = tokenModelLabel(tokens?.topModel ?? null)
  const agent = tokenAgentLabel(tokens?.topAgent ?? null)
  const peak = Math.max(1, ...daily.map(read))

  return {
    user: data.user,
    standing: rank ? standing(rank) : null,
    lead: { slot: 'lead', ...lead, note: sinceLabel(data) },
    months:
      byMonth.length > 1 && topMonth
        ? byMonth.map(({ name, total }) => ({ name, share: total / topMonth.total }))
        : [],
    streak:
      longestStreak && longestStreak.days > 1
        ? {
            slot: 'streak',
            label: 'Streak',
            value: formatNumber(longestStreak.days),
            note: 'days in a row',
            days: longestStreak.days
          }
        : null,
    stats,
    tools:
      tools.length > 0
        ? {
            top: tools[0].name,
            items: tools.map(({ name, share }) => ({ name, share, text: percent(share) })),
            rest: Math.max(0, 1 - tools.reduce((sum, tool) => sum + tool.share, 0))
          }
        : null,
    stack:
      tools.length > 0
        ? []
        : [
            ...(model ? [{ label: 'Top model', value: model }] : []),
            ...(agent ? [{ label: 'Top agent', value: agent }] : [])
          ],
    persona: persona ? PERSONA_COPY[persona].headline : null,
    days: daily.length >= FEWEST_DAYS ? daily.map((day) => read(day) / peak) : []
  }
}
