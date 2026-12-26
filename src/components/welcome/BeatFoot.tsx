import type { ReactNode } from 'react'

/** The lower half of every beat: what is happening on the left, what you can
 *  do about it on the right, primary button last. Stacked on a phone, where
 *  the primary comes first. */
export function BeatFoot({ status, children }: { status: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col justify-between gap-4 p-5 sm:min-h-[92px] sm:flex-row sm:items-center sm:gap-6 sm:px-6">
      {status}
      {children && (
        <div className="flex shrink-0 flex-col-reverse gap-2.5 sm:flex-row sm:items-center">
          {children}
        </div>
      )}
    </div>
  )
}
