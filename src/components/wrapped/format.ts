// Every figure the wrap prints goes through here, so the story, the share
// card, the X post and the unfurl can never disagree about a number.

import { formatNumber } from '@/components/dashboard-v2/format'
import { formatCompactTokenCount, usdDisplayParts } from '@/lib/tokenLeaderboard'
import type { WrapData } from '@/lib/wrapped/types'

const dateFormat = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' })

const SHORT_DATE = dateFormat({ month: 'short', day: 'numeric' })
const LONG_DATE = dateFormat({ month: 'short', day: 'numeric', year: 'numeric' })
const WEEKDAY_DATE = dateFormat({ weekday: 'short', month: 'short', day: 'numeric' })

// Dates arrive as local calendar days. Reading and printing them as UTC keeps
// the viewer's own zone from shifting them.
const utc = (date: string) => new Date(`${date}T00:00:00Z`)

export const shortDate = (date: string) => SHORT_DATE.format(utc(date))
export const longDate = (date: string) => LONG_DATE.format(utc(date))
export const weekdayDate = (date: string) => WEEKDAY_DATE.format(utc(date))

export const sinceLabel = (data: WrapData): string | null =>
  data.range.trackedSince ? `since ${longDate(data.range.trackedSince)}` : null

export const plural = (count: number, one: string, many = `${one}s`) =>
  `${formatNumber(count)} ${count === 1 ? one : many}`

/** A figure split into value and unit, so units can be set smaller. */
export type FigurePart = { value: string; unit?: string }

export function durationParts(ms: number): FigurePart[] {
  const totalMinutes = Math.max(1, Math.floor(ms / 60_000))
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours === 0) return [{ value: String(minutes), unit: 'm' }]
  if (minutes === 0) return [{ value: formatNumber(hours), unit: 'h' }]
  return [
    { value: formatNumber(hours), unit: 'h' },
    { value: String(minutes), unit: 'm' }
  ]
}

export const partsText = (parts: FigurePart[]) =>
  parts.map((part) => `${part.value}${part.unit ?? ''}`).join(' ')

export const duration = (ms: number) => partsText(durationParts(ms))

/** Past ten hours the minutes are noise: "412h", but "4h 39m". */
export function roundDuration(ms: number): string {
  return ms >= 36_000_000 ? `${formatNumber(Math.floor(ms / 3_600_000))}h` : duration(ms)
}

export const compactTokens = (total: number) =>
  formatCompactTokenCount(String(Math.max(0, Math.trunc(total))))

export function usd(value: number): string {
  const { tiny, number } = usdDisplayParts(value.toFixed(2))
  return `${tiny ? 'under ' : ''}$${number}`
}

export function percent(share: number): string {
  const value = share * 100
  if (value > 0 && value < 1) return '<1%'
  return `${Math.round(value)}%`
}

export function hourLabel(hour: number): FigurePart {
  return { value: String(hour % 12 || 12), unit: hour < 12 ? 'am' : 'pm' }
}

/** Where the rank sits, said in the way that is true and least grim. */
export function standing(rank: NonNullable<WrapData['rank']>): string {
  const top = Math.max(1, Math.ceil((rank.position / rank.outOf) * 100))
  if (top <= 50) return `Top ${top}%`
  const behind = rank.outOf - rank.position
  return behind > 0 ? `Ahead of ${plural(behind, 'player')}` : 'On the board'
}
