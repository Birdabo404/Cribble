'use client'

import { useEffect, useState } from 'react'
import { isXAvatarUrl, xAvatarRefreshUrl } from '@/lib/avatarRefresh'

// Shared avatar for queues and dossiers. Remote profile images come from
// arbitrary hosts, so this stays a plain <img> like the rest of the admin
// surface; rotted twimg URLs fall back through unavatar when a handle is
// provided, and the empty/terminal state is a quiet --st-panel-hover disc.

export interface AdminAvatarProps {
  src: string | null
  alt: string
  /** X handle for live refresh when a stored pbs.twimg.com URL has rotted. */
  handle?: string | null
  /** Pixel size (width = height). */
  size?: number
}

export function AdminAvatar({ src, alt, handle, size = 32 }: AdminAvatarProps) {
  const [stage, setStage] = useState<'stored' | 'refresh' | 'empty'>('stored')

  useEffect(() => setStage('stored'), [src, handle])

  const refresh = src && handle && isXAvatarUrl(src) ? xAvatarRefreshUrl(handle) : null
  const shown = stage === 'stored' ? src : stage === 'refresh' ? refresh : null
  const box = { width: size, height: size }

  if (!src || !shown || stage === 'empty') {
    return (
      <span
        aria-hidden
        style={box}
        className="block shrink-0 rounded-full border border-[color:var(--st-border)] bg-[color:var(--st-panel-hover)]"
      />
    )
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={shown}
      alt={alt}
      style={box}
      className="shrink-0 rounded-full border border-[color:var(--st-border)] object-cover"
      onError={() =>
        setStage((s) => {
          if (s === 'stored' && refresh) return 'refresh'
          return 'empty'
        })
      }
    />
  )
}
