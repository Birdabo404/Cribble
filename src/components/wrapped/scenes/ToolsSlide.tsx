import type { WrapData } from '@/lib/wrapped/types'
import { ToolIcon } from '@/components/leaderboard/icons'
import { Figure } from '../Figure'
import { duration, percent } from '../format'
import { Caption } from './parts'

export function ToolsSlide({ data }: { data: WrapData }) {
  const tools = data.topTools.slice(0, 5)
  const leader = tools[0]
  if (!leader) return null

  return (
    <div className="grid h-full grid-cols-1 content-between gap-8 pb-3 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] md:content-center md:items-center md:gap-16">
      <h2>
        <Figure
          parts={[{ value: percent(leader.share).replace('%', ''), unit: '%' }]}
          room="min(100vw - 40px, 420px)"
        />
        <Caption>of tool time went to {leader.name}</Caption>
      </h2>

      <ol className="flex flex-col gap-5">
        {tools.map((tool, i) => (
          <li key={tool.name} className="wrap-enter">
            <div className="flex items-center gap-3">
              <ToolIcon name={tool.name} size={20} className="shrink-0 text-ui-ink" />
              <p className="min-w-0 flex-1 truncate text-[15px] leading-[22px]">
                <span className="font-semibold text-ui-ink">{tool.name}</span>
                {tool.company && tool.company !== tool.name && <span className="ml-2 text-[13px] text-ui-ink-3">{tool.company}</span>}
              </p>
              <p className="shrink-0 text-[13px] tabular-nums leading-5 text-ui-ink-2">
                {duration(tool.activeMs)}
                <span className="ml-3 inline-block min-w-[36px] text-right font-semibold text-ui-ink">
                  {percent(tool.share)}
                </span>
              </p>
            </div>
            <div aria-hidden className="mt-2.5 h-1 bg-ui-line">
              <div
                className={`wrap-grow h-full origin-left ${i === 0 ? 'bg-ui-accent' : 'bg-ui-ink-3'}`}
                style={{ width: `${Math.max(1, (tool.share / leader.share) * 100)}%` }}
              />
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}
