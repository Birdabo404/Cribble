import type { ReactNode, Ref } from 'react'

/** The page's one column: badge, serif headline, a line of copy, the panel. */
export function LoginFrame({
  title,
  titleRef,
  lede,
  children
}: {
  title: ReactNode
  /** Set by callers that move focus to the heading when the view changes. */
  titleRef?: Ref<HTMLHeadingElement>
  lede: string
  children: ReactNode
}) {
  return (
    <div className="relative z-10 mx-auto flex min-h-screen w-full max-w-[28.5rem] flex-col justify-center px-5 pb-12 pt-24 sm:px-6 sm:pb-24 sm:pt-28">
      <p className="lg-rise flex items-center gap-2.5 font-mono text-[11px] tracking-[0.28em] text-zinc-400">
        <span className="lg-diode h-1.5 w-1.5 rounded-full bg-accent" />
        OPEN BETA
      </p>
      <h1
        ref={titleRef}
        tabIndex={-1}
        className="lg-rise mt-4 outline-none font-serif text-[2.7rem] leading-[1.05] text-zinc-300 sm:text-5xl"
        style={{ ['--d' as string]: '40ms' }}
      >
        {title}
      </h1>
      <p
        className="lg-rise mt-6 max-w-sm text-balance text-sm leading-relaxed text-zinc-400"
        style={{ ['--d' as string]: '80ms' }}
      >
        {lede}
      </p>
      <section
        className="lg-rise glass-pop mt-7 rounded-2xl"
        style={{ ['--d' as string]: '120ms' }}
      >
        {children}
      </section>
    </div>
  )
}

/** Emphasized serif word with the landing page's accent underline motif. */
export function Emph({ children }: { children: ReactNode }) {
  return <em className="lg-emph relative text-zinc-50">{children}</em>
}

export function Notice({ tone, children }: { tone: 'error' | 'info'; children: ReactNode }) {
  return (
    <p
      role="alert"
      className={`mb-4 rounded-lg border px-3.5 py-2.5 text-[13px] leading-relaxed ${
        tone === 'error'
          ? 'border-rose-500/25 bg-rose-500/10 text-rose-400'
          : 'border-accent/25 bg-accent/[0.06] text-zinc-200'
      }`}
    >
      {children}
    </p>
  )
}
