'use client'

import { IconEye, IconEyeOff } from '@/components/leaderboard/icons'

export function CrtToggle({
  hidden,
  onToggle
}: {
  hidden: boolean
  onToggle: () => void
}) {
  const label = hidden ? 'Show TV' : 'Hide TV'
  return (
    <div className="bb-seg">
      <button
        type="button"
        className="bb-segbtn bb-tv-btn"
        aria-pressed={hidden}
        aria-label={label}
        title={label}
        data-sfx={hidden ? 'toggleOn' : 'toggleOff'}
        onClick={onToggle}
      >
        {hidden ? <IconEyeOff size={13} /> : <IconEye size={13} />}
        TV
      </button>
    </div>
  )
}
