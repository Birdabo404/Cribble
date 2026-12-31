import type { WrapData } from '@/lib/wrapped/types'
import { formatNumber } from '@/components/dashboard-v2/format'
import { TokenAgentIcon } from '@/components/leaderboard/TokenAgentIcon'
import { tokenAgentLabel, tokenModelLabel } from '@/lib/tokenLeaderboard'
import { FieldSlot } from '../DayField'
import { Figure } from '../Figure'
import { compactTokens, usd } from '../format'
import { Caption, Facts, type Fact } from './parts'

export function TokensSlide({ data }: { data: WrapData }) {
  const { tokens } = data
  if (!tokens) return null
  const model = tokenModelLabel(tokens.topModel)
  const agent = tokenAgentLabel(tokens.topAgent)

  const facts: Fact[] = []
  if (tokens.costUsd !== null) {
    facts.push({ label: 'estimated at API prices', value: usd(tokens.costUsd) })
  }
  if (model) facts.push({ label: 'top model', value: model })
  if (agent) {
    facts.push({
      label: 'top agent',
      value: (
        <>
          <TokenAgentIcon agent={tokens.topAgent} size={16} bare />
          {agent}
        </>
      )
    })
  }

  return (
    <div className="flex h-full flex-col gap-7">
      <h2>
        <Figure parts={[{ value: compactTokens(tokens.total) }]} />
        <Caption>
          tokens burned
          {tokens.total >= 1_000 && (
            <span className="tabular-nums text-ui-ink-3">, {formatNumber(tokens.total)} by the meter</span>
          )}
        </Caption>
      </h2>
      <Facts items={facts} />
      <FieldSlot kind="wave" className="mb-3 min-h-0 w-full flex-1" />
    </div>
  )
}
