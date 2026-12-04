// The landing's page-long colour journey as a pure function of altitude
// (0 at orbit, 1 at touchdown): space-black → stratosphere blue → a deeper
// mesosphere tone → dusk ember rising from the ground, with the fixed star
// field thinning out as the air thickens.
//
// The journey used to be three stacked viewport-sized gradient layers
// cross-faded by element opacity from a --alt custom property. Scaling a
// gradient's stop alphas is the same picture as fading the element, so the
// three now share one layer whose background the scroll runtime rewrites
// only when the altitude crosses a step (see startAtmosphereScrub).

/** Altitude resolution. Each step moves the strongest wash (the ember at
 *  the bottom edge) by about two 8-bit levels, so steps never read as a
 *  pop, and the layer repaints once per step instead of once per frame. */
export const ATMOSPHERE_STEPS = 48

export interface AtmosphereFrame {
  /** Opacity of the star layer; null once the stars have fully thinned
   *  out and the layer can be dropped from the frame. */
  starsOpacity: number | null
  /** background-image for the tint layer, topmost wash first. */
  tint: string
}

const ramp = (alt: number, start: number, span: number) =>
  Math.min(1, Math.max(0, (alt - start) / span))

const alpha = (value: number) => Number(value.toFixed(4))

// A top-to-bottom ramp, written as a radial gradient whose ellipse is so
// wide that only y moves the colour: pixel for pixel the same picture as
// linear-gradient(180deg, …). Firefox's software WebRender shades a
// viewport-sized linear gradient per pixel on every frame the page moves
// over it, but renders a radial one into a cached texture once.
const VERTICAL_RAMP = 'ellipse 1000000% 100% at 50% 0'

// The stars bottom out at 4% of their resting brightness — two levels on
// the brightest speck — from this altitude down.
const STARS_FLOOR = 0.04
const STARS_START = 0.08
const STARS_SPAN = 0.55

export function atmosphereAt(alt: number): AtmosphereFrame {
  const stars = 1 - ramp(alt, STARS_START, STARS_SPAN)
  const strato = ramp(alt, 0.12, 0.24)
  const meso = ramp(alt, 0.42, 0.24)
  const dusk = ramp(alt, 0.7, 0.24)

  const washes: string[] = []
  if (dusk > 0) {
    washes.push(
      `radial-gradient(120% 85% at 50% 100%, rgb(var(--ember-rgb) / ${alpha(0.11 * dusk)}), transparent 62%)`
    )
  }
  if (meso > 0) {
    washes.push(
      `radial-gradient(${VERTICAL_RAMP}, rgb(26 35 64 / ${alpha(0.04 * meso)}), rgb(26 35 64 / ${alpha(0.18 * meso)}))`
    )
  }
  if (strato > 0) {
    washes.push(
      `radial-gradient(${VERTICAL_RAMP}, rgb(11 27 58 / ${alpha(0.05 * strato)}), rgb(11 27 58 / ${alpha(0.16 * strato)}))`
    )
  }

  return {
    starsOpacity: stars <= STARS_FLOOR ? null : alpha(stars),
    tint: washes.length ? washes.join(', ') : 'none'
  }
}

/** Snaps scroll progress (0..1) to its altitude step. */
export function atmosphereStep(progress: number): number {
  return Math.round(Math.min(1, Math.max(0, progress)) * ATMOSPHERE_STEPS)
}
