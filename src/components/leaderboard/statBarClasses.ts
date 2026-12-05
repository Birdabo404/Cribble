// Shared sizing and typography classes for the leaderboard stat strip
// (GLOBAL's StatBar + SeasonCountdown and TOKENS's BurnStat). Keeps
// label scale/tracking, pixel figure scale, subline scale, cell padding,
// and responsive column weights identical across tabs while each tab
// keeps its own surface border, icon tint, and value accent colors.

export const STAT_BAR_GRID_CLS =
  'grid grid-cols-2 overflow-hidden md:grid-cols-4 lg:grid-cols-[minmax(0,0.88fr)_minmax(0,0.88fr)_minmax(0,0.98fr)_minmax(0,1.26fr)]'

export const STAT_CELL_CLS =
  'flex min-w-0 flex-col items-center overflow-hidden px-2.5 py-4 text-center sm:px-3.5 sm:py-5'

export const STAT_LABEL_CLS =
  'flex items-center justify-center gap-1 whitespace-nowrap text-[10px] leading-tight tracking-[0.06em] text-zinc-300 sm:gap-1.5 sm:text-[11px] sm:tracking-[0.14em] md:tracking-[0.05em] lg:tracking-[0.16em]'

export const STAT_VALUE_CLS =
  'mt-3 max-w-full text-[clamp(16px,4.6vw,20px)] leading-none tabular-nums [font-family:var(--font-pixel)] lg:text-[22px] xl:text-[24px]'

export const STAT_HINT_CLS =
  'mt-2 max-w-full text-[11px] leading-tight tracking-[0.06em] text-zinc-400'

export const STAT_ICON_SIZE = 13
