import { compactTokens, plural, roundDuration, shortDate, standing } from './format'
import { PERSONA_COPY } from './persona'
import type { WrapData } from '@/lib/wrapped/types'

export const wrapPath = (username: string) => `/wrapped/2026/${encodeURIComponent(username)}`

export const wrapUrl = (origin: string, username: string) =>
  `${origin.replace(/\/+$/, '')}${wrapPath(username)}`

export const wrapFilename = (username: string, size: string) =>
  `cribble-2026-${username.replace(/[^A-Za-z0-9._-]/g, '') || 'wrap'}-${size}.png`

/** Prefilled copy for the X composer. */
export function wrapShareText(data: WrapData, opts: { isOwn: boolean; origin: string }): string {
  const { user, persona, totals, tokens, rank, range } = data
  const whose = opts.isOwn ? 'My' : `@${user.username}'s`
  const since = range.trackedSince ? ` since ${shortDate(range.trackedSince)}` : ''

  const facts = [
    totals.activeMs > 0
      ? `${roundDuration(totals.activeMs)} with AI tools${since}`
      : `${plural(totals.activeDays, 'active day')}${since}`,
    tokens && tokens.total > 0 && `${compactTokens(tokens.total)} tokens burned`,
    rank && `#${rank.position} right now (${standing(rank).toLowerCase()})`
  ].filter((line): line is string => Boolean(line))

  return [
    `${whose} 2026 on Cribble${persona ? `: ${PERSONA_COPY[persona].headline}` : ''}`,
    '',
    ...facts,
    '',
    wrapUrl(opts.origin, user.username)
  ].join('\n')
}
