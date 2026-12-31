// The words and numbers on the link unfurl.

import { formatNumber } from '@/components/dashboard-v2/format'
import type { WrapData } from '@/lib/wrapped/types'
import { compactTokens, plural, roundDuration, sinceLabel } from './format'
import { PERSONA_COPY } from './persona'
import { isTokenOnly } from './slides'

export interface UnfurlFacts {
  /** The number inside the ring. */
  figure: string
  figureLabel: string
  headline: string
  since: string | null
  /** At most three, best first. */
  rows: Array<{ value: string; label: string }>
}

export function unfurlFacts(data: WrapData): UnfurlFacts {
  const { totals, tokens, rank, longestStreak, persona } = data
  const burned = tokens && tokens.total > 0 ? compactTokens(tokens.total) : null
  const byTokens = isTokenOnly(data) && burned !== null

  const rows: UnfurlFacts['rows'] = []
  if (burned && !byTokens) rows.push({ value: burned, label: 'tokens' })
  if (rank) rows.push({ value: `#${formatNumber(rank.position)}`, label: 'current rank' })
  if (longestStreak && longestStreak.days > 1) {
    rows.push({ value: plural(longestStreak.days, 'day'), label: 'longest streak' })
  }
  rows.push({
    value: formatNumber(totals.activeDays),
    label: totals.activeDays === 1 ? 'active day' : 'active days'
  })

  return {
    figure: byTokens
      ? burned
      : isTokenOnly(data)
        ? formatNumber(totals.activeDays)
        : roundDuration(totals.activeMs),
    figureLabel: byTokens ? 'tokens' : isTokenOnly(data) ? 'active days' : 'with AI tools',
    headline: persona ? PERSONA_COPY[persona].headline : '2026 on Cribble',
    since: sinceLabel(data),
    rows: rows.slice(0, 3)
  }
}
