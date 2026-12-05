'use client'

/**
 * Ambient color field behind the dashboard: two slow-drifting accent orbs
 * plus a neutral wash. Light mode only — the `ambient-glow-field` class is
 * hidden in dark mode (see globals.css), where the backdrop stays pure black.
 */
export function AmbientGlow() {
  return (
    <div
      aria-hidden
      tabIndex={-1}
      className="ambient-glow-field pointer-events-none fixed inset-0 overflow-hidden z-0"
    >
      {/* top wash — slightly lifts the upper page so glass edges read */}
      <div
        className="absolute inset-x-0 top-0 h-[55vh]"
        style={{
          background:
            'linear-gradient(180deg, rgb(var(--accent-rgb) / 0.04), transparent 70%)'
        }}
      />

      {/* primary accent orb — upper right */}
      <div className="ambient-orb-a absolute -top-[18%] right-[-12%] h-[58vh] w-[58vh] rounded-full" />

      {/* secondary accent orb — lower left, dimmer */}
      <div className="ambient-orb-b absolute bottom-[-22%] left-[-14%] h-[64vh] w-[64vh] rounded-full" />

      {/* neutral counter-glow — center, keeps mid-page from going flat */}
      <div className="ambient-orb-c absolute top-[30%] left-[22%] h-[46vh] w-[46vh] rounded-full" />

      <style jsx>{`
        .ambient-orb-a {
          background: radial-gradient(
            circle,
            rgb(var(--accent-rgb) / 0.09),
            rgb(var(--accent-rgb) / 0.03) 45%,
            transparent 70%
          );
          filter: blur(60px);
          animation: ambient-drift-a 26s ease-in-out infinite alternate;
          will-change: transform;
        }
        .ambient-orb-b {
          background: radial-gradient(
            circle,
            rgb(var(--accent-rgb) / 0.06),
            rgb(var(--accent-rgb) / 0.02) 45%,
            transparent 70%
          );
          filter: blur(70px);
          animation: ambient-drift-b 34s ease-in-out infinite alternate;
          will-change: transform;
        }
        .ambient-orb-c {
          background: radial-gradient(circle, rgb(var(--star-rgb) / 0.05), transparent 65%);
          filter: blur(80px);
        }

        @keyframes ambient-drift-a {
          from {
            transform: translate3d(0, 0, 0) scale(1);
          }
          to {
            transform: translate3d(-6vw, 5vh, 0) scale(1.12);
          }
        }
        @keyframes ambient-drift-b {
          from {
            transform: translate3d(0, 0, 0) scale(1.08);
          }
          to {
            transform: translate3d(5vw, -5vh, 0) scale(1);
          }
        }

        /* Firefox re-blurs each drifting orb, and everything in front of the
           field, on every frame. There the falloff is the blurred profile
           baked into the stops (fitted at a 900px-tall viewport, within half
           an 8-bit step), the drift keeps its travel but holds the mid-drift
           scale, and the field scrolls as its own paint slice. */
        :global(html[data-engine='gecko']) .ambient-glow-field {
          overflow-y: auto;
          scrollbar-width: none;
          will-change: scroll-position;
        }
        :global(html[data-engine='gecko']) .ambient-orb-a,
        :global(html[data-engine='gecko']) .ambient-orb-b,
        :global(html[data-engine='gecko']) .ambient-orb-c {
          background: none;
          filter: none;
        }
        :global(html[data-engine='gecko']) .ambient-orb-a::before,
        :global(html[data-engine='gecko']) .ambient-orb-b::before,
        :global(html[data-engine='gecko']) .ambient-orb-c::before {
          content: '';
          position: absolute;
          border-radius: 50%;
        }
        :global(html[data-engine='gecko']) .ambient-orb-a::before {
          inset: calc(-120px - 3%);
          background: radial-gradient(
            closest-side,
            rgb(var(--accent-rgb) / 0.063),
            rgb(var(--accent-rgb) / 0.057) 15%,
            rgb(var(--accent-rgb) / 0.043) 30%,
            rgb(var(--accent-rgb) / 0.026) 45%,
            rgb(var(--accent-rgb) / 0.012) 60%,
            rgb(var(--accent-rgb) / 0.005) 72%,
            transparent 90%
          );
        }
        :global(html[data-engine='gecko']) .ambient-orb-b::before {
          inset: calc(-140px - 2%);
          background: radial-gradient(
            closest-side,
            rgb(var(--accent-rgb) / 0.041),
            rgb(var(--accent-rgb) / 0.037) 15%,
            rgb(var(--accent-rgb) / 0.028) 30%,
            rgb(var(--accent-rgb) / 0.017) 45%,
            rgb(var(--accent-rgb) / 0.007) 60%,
            rgb(var(--accent-rgb) / 0.003) 72%,
            transparent 90%
          );
        }
        :global(html[data-engine='gecko']) .ambient-orb-c::before {
          inset: -160px;
          background: radial-gradient(
            closest-side,
            rgb(var(--star-rgb) / 0.024),
            rgb(var(--star-rgb) / 0.022) 15%,
            rgb(var(--star-rgb) / 0.015) 30%,
            rgb(var(--star-rgb) / 0.008) 45%,
            rgb(var(--star-rgb) / 0.003) 60%,
            transparent 84%
          );
        }
        @keyframes ambient-shift-a {
          to {
            transform: translate3d(-6vw, 5vh, 0);
          }
        }
        @keyframes ambient-shift-b {
          to {
            transform: translate3d(5vw, -5vh, 0);
          }
        }

        @media (prefers-reduced-motion: no-preference) {
          :global(html[data-engine='gecko']) .ambient-orb-a {
            animation-name: ambient-shift-a;
          }
          :global(html[data-engine='gecko']) .ambient-orb-b {
            animation-name: ambient-shift-b;
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .ambient-orb-a,
          .ambient-orb-b {
            animation: none;
          }
        }
      `}</style>
    </div>
  )
}
