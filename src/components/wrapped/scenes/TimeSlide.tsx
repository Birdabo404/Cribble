import type { WrapData } from '@/lib/wrapped/types'
import { formatNumber } from '@/components/dashboard-v2/format'
import { FieldSlot } from '../DayField'
import { Figure } from '../Figure'
import { compactTokens, durationParts, hourLabel, partsText, sinceLabel } from '../format'
import { isTokenOnly } from '../slides'
import { Caption, Facts, type Fact } from './parts'

export function TimeSlide({ data }: { data: WrapData }) {
  const { totals, peakHour, tokens } = data
  const since = sinceLabel(data) ?? ''
  const tokenOnly = isTokenOnly(data)

  const facts: Fact[] = []
  if (tokenOnly) {
    if (tokens) facts.push({ label: 'tokens burned', value: compactTokens(tokens.total) })
  } else {
    facts.push({ label: 'active days', value: formatNumber(totals.activeDays) })
    if (totals.sessions > 0) facts.push({ label: 'sessions', value: formatNumber(totals.sessions) })
    if (totals.visits > 0) facts.push({ label: 'visits', value: formatNumber(totals.visits) })
  }
  if (peakHour !== null) facts.push({ label: 'peak hour', value: partsText([hourLabel(peakHour)]) })

  return (
    <div className="flex h-full flex-col gap-7">
      <h2>
        <Figure
          parts={
            tokenOnly ? [{ value: formatNumber(totals.activeDays) }] : durationParts(totals.activeMs)
          }
        />
        <Caption>
          {tokenOnly
            ? `${totals.activeDays === 1 ? 'active day' : 'active days'} ${since}, straight from the terminal`
            : `with AI tools ${since}`}
        </Caption>
      </h2>
      <Facts items={facts} />
      <FieldSlot kind="skyline" className="min-h-0 w-full flex-1" />
    </div>
  )
}
