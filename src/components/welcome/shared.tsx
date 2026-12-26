'use client'

import type { ReactNode } from 'react'
import { IconCheck, type IconProps } from '@/components/welcome/icons'
import { Button } from '@/components/ui/controls'

/** Every stop the wizard can be on. The active path (a subset, ordered)
 *  is a function of the chosen mode + count mode — see the welcome page. */
export type Stage =
  | 'intro'
  | 'mode'
  | 'team'
  | 'count'
  | 'privacy'
  | 'role'
  | 'goal'
  | 'tools'
  | 'extension'
  | 'agent'

export type IconComponent = (p: IconProps) => JSX.Element

/** What the step cue calls each stop. */
export const STAGE_LABELS: Record<Exclude<Stage, 'intro'>, string> = {
  mode: 'Account',
  team: 'Team plan',
  count: 'What to count',
  privacy: 'Privacy',
  role: 'Your role',
  goal: 'Your goal',
  tools: 'Your tools',
  extension: 'Browser extension',
  agent: 'Coding agent'
}

export function StageShell({
  title,
  subtitle,
  children
}: {
  title: ReactNode
  subtitle: ReactNode
  children: ReactNode
}) {
  return (
    <section>
      <h1 className="ui-title">{title}</h1>
      <p className="ui-body mt-2 max-w-[600px]">{subtitle}</p>
      <div className="mt-8">{children}</div>
    </section>
  )
}

/** The foot of a question: the way back on the left edge, the way on at the
 *  right one. */
export function StageActions({
  onBack,
  note,
  children
}: {
  onBack?: () => void
  note?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="mt-8 flex flex-wrap items-center gap-3">
      {onBack && <Button onClick={onBack}>Back</Button>}
      {note && <p className="ui-small">{note}</p>}
      <div className="ml-auto flex flex-wrap items-center justify-end gap-3">{children}</div>
    </div>
  )
}

/** The filled check of a selection, or the empty ring that offers one. */
export function ChoiceMark({ selected }: { selected: boolean }) {
  return selected ? (
    <span className="ui-pop flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-ui-accent text-ui-on-accent">
      <IconCheck size={13} />
    </span>
  ) : (
    <span className="h-5 w-5 shrink-0 rounded-full border border-ui-line-strong" />
  )
}

/** One option of a question. `card-enter` is the page's entrance hook. */
export function ChoiceCard({
  selected,
  disabled,
  onClick,
  icon,
  title,
  body,
  aside,
  className = ''
}: {
  selected: boolean
  disabled?: boolean
  onClick: () => void
  icon?: ReactNode
  title: ReactNode
  body?: ReactNode
  /** Sits against the check, for a price or a row of marks. */
  aside?: ReactNode
  className?: string
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      disabled={disabled}
      className={`card-enter ui-press ui-choice flex w-full items-start gap-4 p-4 sm:p-5 ${className}`}
    >
      {icon && <span className="mt-px shrink-0 text-ui-ink-2">{icon}</span>}
      <span className="min-w-0 flex-1">
        <span className="ui-heading block">{title}</span>
        {body && <span className="ui-small mt-1 block">{body}</span>}
      </span>
      {aside}
      <ChoiceMark selected={selected} />
    </button>
  )
}

/** A choice small enough to sit in a grid with others. */
export function ChoiceChip({
  selected,
  disabled,
  onClick,
  className = '',
  children
}: {
  selected: boolean
  disabled?: boolean
  onClick: () => void
  className?: string
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={`ui-press ui-choice flex h-11 min-w-0 items-center gap-2.5 rounded-[10px] px-3 text-[14px] font-medium disabled:[&>*]:opacity-50 ${className}`}
    >
      {children}
    </button>
  )
}
