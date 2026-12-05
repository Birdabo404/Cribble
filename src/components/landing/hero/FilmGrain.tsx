'use client'

// FILM GRAIN — one fixed, non-interactive sheet over the whole landing page
// (hero + descent together; app pages never render it). A tiled, pre-baked
// grain bitmap (scripts/make-perf-textures.mjs) at ~4% opacity: sparse
// white and black specks whose own alpha carries the grain, so plain
// source-over blending adds emulsion tooth without graying the picture.
// It used to be an SVG feTurbulence tile under mix-blend-mode: soft-light,
// but a viewport-sized blend group over the live WebGL globe has to be
// re-composited on every globe frame — the slow path in Firefox's
// WebRender. The sheet itself is static; its opacity thickens with scroll
// velocity via --vel, so the grain reads as airframe buffeting: hard on
// the throttle, the picture roughens. z-50 clears the descent HUD (z-40) —
// harmless above everything, since pointer-events-none keeps it out of the
// input path — and the inset-0 frame clips the tile so it can never mint
// scrollbars.
export function FilmGrain() {
  return (
    <div
      aria-hidden
      className="lx-grain pointer-events-none fixed inset-0 z-50 overflow-hidden"
    >
      <div className="lx-grain-tile" />

      <style jsx global>{`
        .lx-grain {
          /* 0.04 is the resting base; --vel is smoothed scroll velocity
             (0..1) written on this sheet by the scroll runtime. The var()
             fallback of 0 means the sheet renders at exactly the base
             opacity until (or unless) the motion layer arms. */
          opacity: calc(0.04 + var(--vel, 0) * 0.045);
        }
        /* A notch lower on the light theme: black specks on white paper
           read stronger than white specks on space-black. */
        html.light .lx-grain {
          opacity: calc(0.035 + var(--vel, 0) * 0.04);
        }
        /* Only the full tier ever moves --vel; promote the sheet there so
           the per-frame opacity retarget is compositor-only instead of a
           fullscreen repaint. Off the full tier the opacity is static and
           promotion would be a pure memory cost — and Gecko never runs
           the velocity ticker (see armLandingRuntime), so it stays out. */
        html.lx-motion-full:not([data-engine='gecko']) .lx-grain {
          will-change: opacity;
        }
        .lx-grain-tile {
          position: absolute;
          inset: 0;
          background-image: url('/textures/grain-256.png');
          background-size: 256px 256px;
        }
        /* Reduced motion: pin the grain at its resting opacity so it can
           never pulse with velocity — the static texture stays, exactly as
           it did when this rule dropped the jitter animation. */
        @media (prefers-reduced-motion: reduce) {
          .lx-grain {
            opacity: 0.04;
          }
          html.light .lx-grain {
            opacity: 0.035;
          }
        }
      `}</style>
    </div>
  )
}
