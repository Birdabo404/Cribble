// Story controls, drawn on one 20px grid with one 1.5px stroke.

import type { ReactNode } from 'react'

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 20 20"
      className="shrink-0"
      width={20}
      height={20}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  )
}

const SPEAKER = 'M9.5 4.5 6 7.5H3.5v5H6l3.5 3z'

export const IconSoundOn = () => (
  <Icon>
    <path d={SPEAKER} />
    <path d="M12.5 7.8a3.2 3.2 0 0 1 0 4.4M14.8 5.6a6.3 6.3 0 0 1 0 8.8" />
  </Icon>
)

export const IconSoundOff = () => (
  <Icon>
    <path d={SPEAKER} />
    <path d="m13 8 4 4m0-4-4 4" />
  </Icon>
)

export const IconPause = () => (
  <Icon>
    <path d="M7.5 5v10M12.5 5v10" />
  </Icon>
)

export const IconPlay = () => (
  <Icon>
    <path d="M7 4.8v10.4l8-5.2z" fill="currentColor" />
  </Icon>
)

export const IconBack = () => (
  <Icon>
    <path d="m12 5-5 5 5 5" />
  </Icon>
)

export const IconForward = () => (
  <Icon>
    <path d="m8 5 5 5-5 5" />
  </Icon>
)

export const IconDownload = () => (
  <Icon>
    <path d="M10 3.5v9M6.5 9.2 10 12.7l3.5-3.5M4 16.5h12" />
  </Icon>
)

export const IconCopy = () => (
  <Icon>
    <rect x="7.5" y="7.5" width="9" height="9" rx="2" />
    <path d="M12.5 7.5v-2a2 2 0 0 0-2-2h-5a2 2 0 0 0-2 2v5a2 2 0 0 0 2 2h2" />
  </Icon>
)
