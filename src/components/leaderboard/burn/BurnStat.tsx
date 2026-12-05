// One cell of the stat strip above the board — PLAYERS / TOKENS TORCHED /
// EST. BURN / TOP BURNER on CLI, AGENTS RUN in EST. BURN's seat on GROK BUILD.
// Shares sizing and typography classes with GLOBAL's StatBar while
// BurnStyles paints the ember hairlines between cells.

import type { CSSProperties, ReactNode } from 'react'
import {
  STAT_CELL_CLS,
  STAT_HINT_CLS,
  STAT_LABEL_CLS,
  STAT_VALUE_CLS
} from '@/components/leaderboard/statBarClasses'

export function BurnStat({
  icon,
  label,
  hint,
  valueStyle,
  valueTitle,
  children
}: {
  icon: ReactNode
  label: string
  hint?: string
  valueStyle?: CSSProperties
  valueTitle?: string
  children: ReactNode
}) {
  return (
    <div className={`bb-stat ${STAT_CELL_CLS}`}>
      <div className={STAT_LABEL_CLS}>
        {icon}
        {label}
      </div>
      <div
        className={`${STAT_VALUE_CLS} truncate text-zinc-50`}
        style={valueStyle}
        title={valueTitle}
      >
        {children}
      </div>
      {hint && <div className={`${STAT_HINT_CLS} [text-wrap:balance]`}>{hint}</div>}
    </div>
  )
}
