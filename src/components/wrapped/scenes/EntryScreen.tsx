import type { CSSProperties } from 'react'
import Link from 'next/link'
import type { WrapData } from '@/lib/wrapped/types'
import { Button } from '@/components/ui/controls'
import { FieldSlot } from '../DayField'
import { sinceLabel } from '../format'
import { IconPlay } from '../icons'
import { WrapAvatar } from '../WrapAvatar'
import { RING_STAGE } from './PersonaSlide'

export function EntryScreen({
  data,
  isOwn,
  onStart
}: {
  data: WrapData
  isOwn: boolean
  onStart: () => void
}) {
  const since = sinceLabel(data)
  const ring: CSSProperties = { width: 'var(--ring)', height: 'var(--ring)' }

  return (
    <div
      className={`flex h-full flex-col items-center justify-between gap-4 md:grid md:grid-cols-[auto_minmax(0,1fr)] md:items-center md:gap-20 ${RING_STAGE}`}
    >
      <div className="relative flex shrink-0 items-center justify-center" style={ring}>
        <FieldSlot kind="ring" className="absolute inset-0" />
        <WrapAvatar user={data.user} size="calc(var(--ring) * 0.4)" className="wrap-enter" />
      </div>

      <div className="flex w-full max-w-[420px] flex-col items-center text-center md:items-start md:text-left">
        <h1 className="wrap-enter">
          <span className="sr-only">{isOwn ? 'Your' : `@${data.user.username}'s`} 2026 on Cribble</span>
          <span
            aria-hidden
            className="block font-display text-[104px] font-semibold leading-[0.9] tracking-[-0.05em] text-ui-ink md:text-[168px]"
          >
            2026
          </span>
        </h1>
        <p className="wrap-enter mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-[15px] leading-[22px] text-ui-ink-2 md:mt-6 md:justify-start">
          <span className="max-w-[240px] truncate font-semibold text-ui-ink">@{data.user.username}</span>
          {since && (
            <span className="rounded-md border border-ui-line-strong px-2 text-[13px] leading-6">
              {since}
            </span>
          )}
        </p>
        <div className="wrap-enter mt-7 flex w-full flex-col items-center gap-5 md:mt-9 md:w-auto md:items-start">
          <Button variant="primary" onClick={onStart} className="w-full md:w-auto md:min-w-[200px]">
            <IconPlay />
            {isOwn ? 'Play your 2026' : 'Play their 2026'}
          </Button>
          {!isOwn && (
            <Link href="/wrapped/2026" className="ui-link text-[13px] leading-5 text-ui-ink-2">
              Get your 2026 wrap
            </Link>
          )}
        </div>
      </div>
    </div>
  )
}
