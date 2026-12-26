import type { ReactNode } from 'react'

function Stroke({ size = 16, children }: { size?: number; children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      className="shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  )
}

export const CheckIcon = () => (
  <Stroke>
    <path d="M20 6 9 17l-5-5" />
  </Stroke>
)

export const CopyIcon = () => (
  <Stroke>
    <rect width="13" height="13" x="8" y="8" rx="2" />
    <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
  </Stroke>
)

export const ShareIcon = () => (
  <Stroke>
    <path d="M12 15V3" />
    <path d="m7 8 5-5 5 5" />
    <path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
  </Stroke>
)

export const ChevronRightIcon = () => (
  <Stroke>
    <path d="m9 6 6 6-6 6" />
  </Stroke>
)

export const ChevronDownIcon = () => (
  <Stroke size={14}>
    <path d="m6 9 6 6 6-6" />
  </Stroke>
)

export const ArrowLeftIcon = () => (
  <Stroke size={14}>
    <path d="M19 12H5" />
    <path d="m12 19-7-7 7-7" />
  </Stroke>
)

/** Google allows only this version of its mark: the gradient one, in colour. */
export function GoogleIcon() {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a small static mark; next/image has nothing to optimise
    <img src="/brands/google.png" alt="" width={18} height={18} className="h-[18px] w-[18px]" />
  )
}

export function GithubIcon() {
  return (
    <svg className="h-[18px] w-[18px]" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.5 7.5 0 0 1 2-.27c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
    </svg>
  )
}

export function XIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.8l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  )
}

export function Spinner() {
  return (
    <span
      className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
      aria-hidden
    />
  )
}
