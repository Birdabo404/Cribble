'use client'

// The controls of the product UI (tokens and classes: "Product UI" in
// globals.css). One button pair, one icon button, one status line.
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { IconAlert, IconCheck, IconOpenTab } from '@/components/welcome/icons'

export type ButtonVariant = 'primary' | 'secondary'

const BUTTON_CLASS: Record<ButtonVariant, string> = {
  primary: 'ui-press ui-btn ui-btn-primary',
  secondary: 'ui-press ui-btn ui-btn-secondary'
}

export function Button({
  variant = 'secondary',
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return <button type="button" className={`${BUTTON_CLASS[variant]} ${className}`} {...rest} />
}

/** A button that opens another site. Always a new tab, and says so. */
export function ButtonLink({
  variant = 'secondary',
  href,
  icon,
  onClick,
  children
}: {
  variant?: ButtonVariant
  href: string
  icon?: ReactNode
  onClick?: () => void
  children: ReactNode
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={onClick}
      className={BUTTON_CLASS[variant]}
    >
      {icon}
      {children}
      {variant === 'primary' && <IconOpenTab size={16} />}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  )
}

export function IconButton({
  label,
  onClick,
  children
}: {
  label: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="ui-press ui-icon-btn"
    >
      {children}
    </button>
  )
}

export type StatusKind = 'plain' | 'waiting' | 'live' | 'done' | 'problem'

export function StatusMark({ kind }: { kind: Exclude<StatusKind, 'plain'> }) {
  switch (kind) {
    case 'waiting':
      return (
        <svg viewBox="0 0 16 16" width={16} height={16} fill="none" className="ui-spinner" aria-hidden>
          <circle cx="8" cy="8" r="6.25" strokeWidth="1.5" className="stroke-ui-line-strong" />
          <path d="M8 1.75A6.25 6.25 0 0 1 14.25 8" strokeWidth="1.5" strokeLinecap="round" className="stroke-ui-ink" />
        </svg>
      )
    case 'live':
      return (
        <span className="relative flex h-2 w-2" aria-hidden>
          <span className="ui-live absolute inset-0 rounded-full bg-ui-ok" />
          <span className="relative h-2 w-2 rounded-full bg-ui-ok" />
        </span>
      )
    case 'done':
      return <IconCheck size={17} className="ui-pop text-ui-ok" />
    case 'problem':
      return <IconAlert size={17} className="text-ui-accent-text" />
    default: {
      const exhaustive: never = kind
      return exhaustive
    }
  }
}

/** What is happening right now, in one line and one note. */
export function StatusLine({
  kind,
  title,
  note
}: {
  kind: StatusKind
  title: string
  note?: ReactNode
}) {
  return (
    <div className="flex min-w-0 gap-3">
      {kind !== 'plain' && (
        <span className="flex h-[22px] w-4 shrink-0 items-center justify-center">
          <StatusMark key={kind} kind={kind} />
        </span>
      )}
      <div className="min-w-0">
        <p role="status" className="ui-heading">
          {title}
        </p>
        {note && <p className="ui-small mt-0.5">{note}</p>}
      </div>
    </div>
  )
}
