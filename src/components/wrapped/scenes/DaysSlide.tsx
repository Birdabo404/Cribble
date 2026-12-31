import type { WrapData } from '@/lib/wrapped/types'
import { FieldSlot } from '../DayField'
import { Figure } from '../Figure'
import { compactTokens, durationParts, shortDate, weekdayDate, type FigurePart } from '../format'
import { dayAmount } from '../slides'
import { Caption } from './parts'

export function DaysSlide({ data }: { data: WrapData }) {
  const { longestStreak, busiestDay } = data
  // A one-day streak is just a day, so the busiest one leads instead.
  const streak = longestStreak && longestStreak.days > 1 ? longestStreak : null

  let figure: FigurePart[] = []
  let caption = ''
  if (streak) {
    figure = [{ value: String(streak.days) }]
    caption = `days in a row, ${shortDate(streak.start)} to ${shortDate(streak.end)}`
  } else if (busiestDay) {
    figure =
      busiestDay.activeMs > 0
        ? durationParts(busiestDay.activeMs)
        : [{ value: compactTokens(busiestDay.tokens) }]
    caption = `${busiestDay.activeMs > 0 ? '' : 'tokens '}on ${weekdayDate(busiestDay.date)}, the busiest day`
  }

  return (
    <div className="flex h-full flex-col gap-7 md:grid md:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] md:items-center md:gap-14">
      <div>
        <h2>
          <Figure parts={figure} room="min(100vw - 40px, 380px)" />
          <Caption>{caption}</Caption>
        </h2>
        {streak && busiestDay && (
          <dl className="wrap-enter mt-6 flex items-start gap-3">
            {/* The key to the one light mark in the field. */}
            <span aria-hidden className="mt-[5px] h-3 w-3 shrink-0 bg-ui-ink" />
            <div>
              <dt className="text-[13px] leading-5 text-ui-ink-3">Busiest day</dt>
              <dd className="text-[15px] leading-[22px] text-ui-ink-2">
                <span className="block font-semibold text-ui-ink">{weekdayDate(busiestDay.date)}</span>
                {dayAmount(busiestDay)}
              </dd>
            </div>
          </dl>
        )}
      </div>
      <FieldSlot kind="calendar" className="min-h-0 w-full flex-1 md:h-[340px] md:flex-none" />
    </div>
  )
}
