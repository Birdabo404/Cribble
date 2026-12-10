'use client'

// HOME FOOTER — quiet Obvious-style bookend at the very bottom of the
// landing page (only mounted inside Descent, never on inner app routes).
//
// Design & performance notes:
//  · Static markup + CSS only — no blur, no backdrop-filter, no shadows,
//    no infinite or scroll-linked animations (preserves the #107 Firefox
//    60fps budget).
//  · No status dot: /api/status hits Supabase (notice log + DB health
//    probe) and no lightweight non-Supabase health endpoint exists, so we
//    omit status text rather than faking it.
//  · Aligns to the exact .page-zoom-out (0.9) content rail above it via
//    max-w-[64.8rem] + md:px-[1.35rem] without applying CSS zoom, keeping
//    13px label sizing and vw wordmark scaling identical in Blink & Gecko.

import Link from 'next/link'

const META_LINK =
  'text-[color:var(--lx-ink-dim)] transition-colors hover:text-[color:var(--lx-ink)]'

export function HomeFooter() {
  return (
    <footer data-home-footer className="relative w-full">
      <div className="mx-auto w-full max-w-[64.8rem] px-6 md:px-[1.35rem]">
        <div
          data-home-footer-meta
          className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-[color:var(--lx-line)] py-5 font-data text-[13px] uppercase tracking-[0.06em] text-[color:var(--lx-ink-dim)] sm:tracking-[0.2em]"
        >
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 sm:gap-x-3.5">
            <span className="whitespace-nowrap">&copy; 2026 Cribble</span>
            <span className="inline-flex items-center gap-x-2.5 whitespace-nowrap sm:gap-x-3.5">
              <span aria-hidden="true" className="text-[color:var(--lx-ink-faint)]">
                &middot;
              </span>
              <Link href="/leaderboard" className={META_LINK}>
                Leaderboard
              </Link>
            </span>
            <span className="inline-flex items-center gap-x-2.5 whitespace-nowrap sm:gap-x-3.5">
              <span aria-hidden="true" className="text-[color:var(--lx-ink-faint)]">
                &middot;
              </span>
              <a
                href="https://github.com/Birdabo404/Cribble"
                target="_blank"
                rel="noreferrer"
                className={META_LINK}
              >
                GitHub
              </a>
            </span>
          </div>
        </div>

        <div
          data-home-wordmark-wrap
          aria-hidden="true"
          className="lx-footer-wordmark-wrap select-none"
        >
          <span
            data-home-wordmark
            className="lx-footer-wordmark font-display"
          >
            CRIBBLE.
          </span>
        </div>
      </div>

      <style jsx>{`
        .lx-footer-wordmark-wrap {
          width: 100%;
          overflow: hidden;
          margin-top: 0.75rem;
          line-height: 1;
        }

        .lx-footer-wordmark {
          display: block;
          width: 100%;
          text-align: center;
          font-weight: 700;
          font-size: clamp(3.25rem, calc(25.2vw - 12px), 15.6rem);
          line-height: 0.84;
          letter-spacing: -0.045em;
          white-space: nowrap;
          margin-bottom: -0.25em;
          background-image: linear-gradient(
            to bottom,
            transparent 0%,
            transparent 16%,
            rgb(var(--accent-rgb) / 0.08) 30%,
            rgb(var(--accent-rgb) / 0.38) 50%,
            var(--lx-signal) 76%
          );
          background-clip: text;
          -webkit-background-clip: text;
          color: transparent;
          -webkit-text-fill-color: transparent;
        }
      `}</style>
    </footer>
  )
}
