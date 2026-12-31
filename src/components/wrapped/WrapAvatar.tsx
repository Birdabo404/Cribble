'use client'

import { useEffect, useState } from 'react'
import { avatarSources } from './avatarSources'

/** The avatar, or the first letter when there is none or it will not load. */
export function WrapAvatar({
  user,
  size,
  className = ''
}: {
  user: { username: string; avatarUrl: string | null }
  /** Any CSS length. */
  size: string
  className?: string
}) {
  const [failed, setFailed] = useState(0)
  useEffect(() => setFailed(0), [user.avatarUrl])
  const src = avatarSources(user.avatarUrl)[failed]

  const box = { width: size, height: size }
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- html-to-image needs a plain img
      <img
        key={src}
        src={src}
        alt=""
        draggable={false}
        onError={() => setFailed((n) => n + 1)}
        className={`shrink-0 rounded-full object-cover ${className}`}
        style={box}
      />
    )
  }
  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center rounded-full bg-ui-raised font-display font-semibold text-ui-ink ${className}`}
      style={{ ...box, fontSize: `calc(${size} * 0.42)` }}
    >
      {user.username[0]?.toUpperCase() ?? '?'}
    </span>
  )
}
