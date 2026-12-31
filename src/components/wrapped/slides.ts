// Which slides a wrap has, how long each holds, and what each one says to a
// screen reader. Pure: the whole skip policy is testable from here.

import { formatNumber } from '@/components/dashboard-v2/format'
import {
  compactTokens,
  duration,
  percent,
  plural,
  shortDate,
  sinceLabel,
  standing,
  usd,
  weekdayDate
} from './format'
import { PERSONA_COPY } from './persona'
import type { WrapData } from '@/lib/wrapped/types'

export type SlideId = 'time' | 'tools' | 'days' | 'tokens' | 'rank' | 'persona' | 'share'
export type SceneId = 'entry' | SlideId

/** How long a slide holds before it moves on. The share card waits. */
export const SLIDE_MS: Record<SlideId, number | null> = {
  time: 7_000,
  tools: 8_000,
  days: 8_000,
  tokens: 7_500,
  rank: 6_500,
  persona: 7_500,
  share: null
}

export function buildSlides(data: WrapData): SlideId[] {
  if (data.empty) return []
  const slides: SlideId[] = ['time']
  if (data.topTools.length > 0) slides.push('tools')
  if (data.daily.length > 0 && (data.busiestDay || data.longestStreak)) slides.push('days')
  if (data.tokens !== null && data.tokens.total > 0) slides.push('tokens')
  if (data.rank !== null) slides.push('rank')
  if (data.persona !== null) slides.push('persona')
  slides.push('share')
  return slides
}

/** No browser time at all: the wrap leads with days and tokens instead. */
export const isTokenOnly = (data: WrapData) => data.totals.activeMs === 0

const sentence = (...parts: Array<string | null | false>) =>
  parts.filter(Boolean).join('. ') + '.'

/** The slide as one spoken passage. */
export function describeSlide(id: SlideId, data: WrapData): string {
  const { totals, topTools, busiestDay, longestStreak, tokens, rank, persona } = data
  switch (id) {
    case 'time':
      return isTokenOnly(data)
        ? sentence(
            `${plural(totals.activeDays, 'active day')} ${sinceLabel(data) ?? ''}`.trim(),
            tokens && `${compactTokens(tokens.total)} tokens burned`
          )
        : sentence(
            `${duration(totals.activeMs)} with AI tools ${sinceLabel(data) ?? ''}`.trim(),
            plural(totals.activeDays, 'active day'),
            plural(totals.sessions, 'session'),
            plural(totals.visits, 'visit')
          )
    case 'tools':
      return sentence(
        'Top tools',
        ...topTools.map((tool) => `${tool.name}, ${percent(tool.share)}, ${duration(tool.activeMs)}`)
      )
    case 'days':
      return sentence(
        longestStreak &&
          `Longest streak: ${plural(longestStreak.days, 'day')}, ${shortDate(longestStreak.start)} to ${shortDate(longestStreak.end)}`,
        busiestDay && `Busiest day: ${weekdayDate(busiestDay.date)}, ${dayAmount(busiestDay)}`
      )
    case 'tokens':
      return tokens
        ? sentence(
            `${compactTokens(tokens.total)} tokens burned`,
            tokens.costUsd !== null && `Estimated cost ${usd(tokens.costUsd)}`
          )
        : ''
    case 'rank':
      return rank
        ? sentence(
            `Current rank: number ${formatNumber(rank.position)} of ${plural(rank.outOf, 'player')}`,
            standing(rank)
          )
        : ''
    case 'persona':
      return persona
        ? `${PERSONA_COPY[persona].headline}. ${PERSONA_COPY[persona].subtitle}`
        : ''
    case 'share':
      return 'Your share card is ready to download, copy or post.'
    default: {
      const exhaustive: never = id
      return exhaustive
    }
  }
}

/** What a single day amounted to: time, tokens, or both. */
export function dayAmount(day: { activeMs: number; tokens: number }): string {
  const parts = [
    day.activeMs > 0 && duration(day.activeMs),
    day.tokens > 0 && `${compactTokens(day.tokens)} tokens`
  ].filter(Boolean)
  return parts.join(', ')
}
