// The parts every piece of nav chrome is built from: one row, one icon
// button, one keycap, one count. The rail, the top bar, the drawer and the
// controls that live in them (search, notifications, account, theme, sound)
// all take their look from here, so the two layouts can't drift apart.
//
// Colors are the --ui-* roles from "Product UI" in globals.css.

import type { ReactNode } from 'react'

/** Where a full-width row lives. */
export type NavRowHost = 'rail' | 'drawer'

export const NAV_FOCUS =
  'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ui-accent'

const PRESS = 'transition-[color,background-color,transform] duration-150 active:scale-[0.99]'
const IDLE = 'text-ui-ink-2 hover:bg-ui-raised/70 hover:text-ui-ink'
const ACTIVE = 'bg-ui-raised text-ui-ink'
/** Idle until reached for, then a muted red. */
export const NAV_DANGER =
  'text-ui-ink-2 hover:bg-red-500/10 hover:text-red-700 dark:hover:text-red-400'

const ROW_SIZE: Record<NavRowHost, string> = {
  rail: 'nav-row h-9 text-[13px]',
  drawer: 'h-11 text-[14px]'
}

function rowClass(host: NavRowHost, tone: string): string {
  return `${ROW_SIZE[host]} relative mx-2 flex w-[calc(100%-1rem)] shrink-0 items-center rounded-lg text-left font-medium ${PRESS} ${NAV_FOCUS} ${tone}`
}

export function navRowClass(host: NavRowHost, active = false): string {
  return rowClass(host, active ? ACTIVE : IDLE)
}

export function navDangerRowClass(host: NavRowHost): string {
  return rowClass(host, NAV_DANGER)
}

/** Text link in the top bar. */
export function navTabClass(active: boolean): string {
  return `flex h-8 shrink-0 items-center rounded-lg px-2.5 text-[13px] font-medium ${PRESS} ${NAV_FOCUS} ${
    active ? ACTIVE : IDLE
  }`
}

/** Square icon button in the top bar: 44px to touch, 32px from md up. */
export function navIconButtonClass(active = false): string {
  return `relative flex h-11 w-11 shrink-0 items-center justify-center rounded-lg md:h-8 md:w-8 ${PRESS} ${NAV_FOCUS} ${
    active ? ACTIVE : IDLE
  }`
}

/**
 * The inside of a row: a fixed 48px icon column, then the label. In the rail
 * the label sits in a clip that shrinks with the chassis, so the icons never
 * move, and a tooltip stands in for it while collapsed.
 */
export function NavRowContent({
  host,
  icon,
  label,
  trailing,
  tip
}: {
  host: NavRowHost
  icon: ReactNode
  label: ReactNode
  /** Right-aligned detail: a keycap, a count, a time. */
  trailing?: ReactNode
  /** Collapsed-rail tooltip; the label when omitted. */
  tip?: ReactNode
}) {
  const text = (
    <>
      <span className="truncate">{label}</span>
      {trailing && (
        <span className="ml-auto flex shrink-0 items-center pl-2 pr-2.5">{trailing}</span>
      )}
    </>
  )
  return (
    <>
      <span className="relative flex w-12 shrink-0 items-center justify-center">{icon}</span>
      {host === 'rail' ? (
        <>
          <span className="nav-label-clip">
            <span className="nav-label">{text}</span>
          </span>
          <span className="nav-tip" aria-hidden>
            {tip ?? label}
          </span>
        </>
      ) : (
        <span className="flex min-w-0 flex-1 items-center">{text}</span>
      )}
    </>
  )
}

export function Keycap({ children }: { children: ReactNode }) {
  return (
    <kbd className="flex h-[18px] min-w-[18px] items-center justify-center rounded border border-ui-line px-1 font-sans text-[11px] font-medium leading-none text-ui-ink-3">
      {children}
    </kbd>
  )
}

export function CountBadge({ count, className = '' }: { count: number; className?: string }) {
  return (
    <span
      className={`flex h-4 min-w-4 items-center justify-center rounded-full bg-ui-accent px-1 text-[10px] font-semibold leading-none tabular-nums text-ui-on-accent ${className}`}
    >
      {count > 9 ? '9+' : count}
    </span>
  )
}

export function NavWordmark({ className = '' }: { className?: string }) {
  return (
    <span
      className={`whitespace-nowrap text-[13px] font-semibold tracking-[0.16em] text-ui-ink ${className}`}
    >
      CRIBBLE<span className="text-ui-accent">.</span>
    </span>
  )
}
