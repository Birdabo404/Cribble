import type { WrapData } from '@/lib/wrapped/types'
import { formatNumber } from '@/components/dashboard-v2/format'
import { FieldSlot } from '../DayField'
import { Figure } from '../Figure'
import { standing } from '../format'
import { Caption } from './parts'

export function RankSlide({ data }: { data: WrapData }) {
  const { rank } = data
  if (!rank) return null
  const climbed = rank.outOf > 1 ? (rank.outOf - rank.position) / (rank.outOf - 1) : 1

  return (
    <div className="flex h-full flex-col justify-center gap-16 pb-6 md:gap-20">
      <h2>
        <Figure parts={[{ value: `#${formatNumber(rank.position)}` }]} max={232} />
        <Caption>
          <span className="font-semibold text-ui-ink">{standing(rank)}</span>, with{' '}
          {formatNumber(rank.outOf)} playing. This is the current rank, and it is still moving.
        </Caption>
      </h2>

      {/* Last place on the left, first on the right. The days lie down to
          become the ruler. */}
      <div aria-hidden className="relative">
        <span
          className="absolute top-0 h-9 w-0.5 -translate-x-1/2 -translate-y-3"
          style={{ left: `${climbed * 100}%` }}
        >
          <span className="wrap-land block h-full w-full bg-ui-ink" />
        </span>
        <FieldSlot kind="line" className="h-3 w-full" />
        <div className="wrap-enter mt-6 flex justify-between text-[13px] tabular-nums leading-5 text-ui-ink-3">
          <span>#{formatNumber(rank.outOf)}</span>
          <span>#1</span>
        </div>
      </div>
    </div>
  )
}
