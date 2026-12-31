// The two pieces of text layout every data slide shares.

import type { ReactNode } from 'react'

export interface Fact {
  label: string
  value: ReactNode
}

/** Small facts under a big one: value over label, wrapping as needed. */
export function Facts({ items }: { items: Fact[] }) {
  if (items.length === 0) return null
  return (
    <dl className="wrap-enter flex flex-wrap gap-x-8 gap-y-3">
      {items.map((item) => (
        <div key={item.label} className="flex flex-col-reverse">
          <dt className="text-[13px] leading-5 text-ui-ink-3">{item.label}</dt>
          <dd className="flex min-h-[22px] items-center gap-2 text-[15px] font-semibold tabular-nums leading-[22px] text-ui-ink">
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** The sentence that finishes the numeral above it. */
export function Caption({ children }: { children: ReactNode }) {
  return <span className="wrap-enter ui-body mt-3 block font-normal tracking-normal">{children}</span>
}
