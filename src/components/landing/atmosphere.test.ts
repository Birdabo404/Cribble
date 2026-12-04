import { describe, expect, it } from 'vitest'
import { ATMOSPHERE_STEPS, atmosphereAt, atmosphereStep } from './atmosphere'

const RAMP = 'radial-gradient(ellipse 1000000% 100% at 50% 0'

describe('atmosphereAt', () => {
  it('is bare space at orbit: full stars, no tint', () => {
    expect(atmosphereAt(0)).toEqual({ starsOpacity: 1, tint: 'none' })
    expect(atmosphereAt(0.08)).toEqual({ starsOpacity: 1, tint: 'none' })
  })

  it('brings the stratosphere in first, thinning the stars', () => {
    const frame = atmosphereAt(0.24)
    expect(frame.tint).toBe(`${RAMP}, rgb(11 27 58 / 0.025), rgb(11 27 58 / 0.08))`)
    expect(frame.starsOpacity).toBeCloseTo(1 - 0.16 / 0.55, 4)
  })

  it('stacks the washes topmost-first: dusk over meso over strato', () => {
    const { tint } = atmosphereAt(1)
    expect(tint).toBe(
      [
        'radial-gradient(120% 85% at 50% 100%, rgb(var(--ember-rgb) / 0.11), transparent 62%)',
        `${RAMP}, rgb(26 35 64 / 0.04), rgb(26 35 64 / 0.18))`,
        `${RAMP}, rgb(11 27 58 / 0.05), rgb(11 27 58 / 0.16))`
      ].join(', ')
    )
  })

  it('drops the star layer once it reaches its 4% floor', () => {
    expect(atmosphereAt(0.6).starsOpacity).not.toBeNull()
    expect(atmosphereAt(0.61).starsOpacity).toBeNull()
    expect(atmosphereAt(1).starsOpacity).toBeNull()
  })

  it('moves no gradient stop by more than 1.6% alpha per step', () => {
    // Bottom wash first: washes arrive on top of the list, so reversing
    // lines a wash that has not arrived yet up with a missing entry.
    const stops = (alt: number) =>
      [...atmosphereAt(alt).tint.matchAll(/\/ ([\d.]+)\)/g)]
        .map((match) => Number(match[1]))
        .reverse()
    for (let step = 1; step <= ATMOSPHERE_STEPS; step++) {
      const prev = stops((step - 1) / ATMOSPHERE_STEPS)
      stops(step / ATMOSPHERE_STEPS).forEach((value, i) => {
        expect(Math.abs(value - (prev[i] ?? 0))).toBeLessThan(0.016)
      })
    }
  })
})

describe('atmosphereStep', () => {
  it('snaps progress to the step grid and clamps out-of-range input', () => {
    expect(atmosphereStep(0)).toBe(0)
    expect(atmosphereStep(0.5)).toBe(ATMOSPHERE_STEPS / 2)
    expect(atmosphereStep(1)).toBe(ATMOSPHERE_STEPS)
    expect(atmosphereStep(-0.2)).toBe(0)
    expect(atmosphereStep(1.3)).toBe(ATMOSPHERE_STEPS)
  })
})
