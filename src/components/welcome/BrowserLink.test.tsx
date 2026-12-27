// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import gsap from 'gsap'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// jsdom has no matchMedia, and lib/motion caches the query on first use, so
// one mutable stub stands in for the OS setting throughout. It has no canvas
// either: LiquidMark's WebGL probe gets the null it would get without WebGL.
const os = vi.hoisted(() => {
  const query = { matches: false, addEventListener() {}, removeEventListener() {} }
  window.matchMedia = (() => query) as unknown as typeof window.matchMedia
  HTMLCanvasElement.prototype.getContext = () => null
  return query
})

import { BrowserLink, LINK_ROUND_TRIP_MS, type BrowserLinkState } from './BrowserLink'

let host: HTMLDivElement
let root: Root
let hidden = false

const view = (state: BrowserLinkState) => <BrowserLink browser="chrome" state={state} />
const show = (state: BrowserLinkState) => act(() => root.render(view(state)))
const find = (selector: string) => host.querySelector<HTMLElement>(selector)
/** What a fresh mount of `state` looks like with no motion in play. */
const staticFrame = (state: BrowserLinkState) => {
  const box = document.createElement('div')
  const fresh = createRoot(box)
  act(() => fresh.render(view(state)))
  const html = box.innerHTML
  act(() => fresh.unmount())
  return html
}
const animations = () => gsap.globalTimeline.getChildren(true, true, true)
const loop = () => {
  const timelines = gsap.globalTimeline.getChildren(false, false, true)
  expect(timelines).toHaveLength(1)
  return timelines[0] as gsap.core.Timeline
}
const setHidden = (value: boolean) => {
  hidden = value
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  // The two utilities the loop starts from; Tailwind doesn't run here.
  document.head.innerHTML = '<style>.opacity-0{opacity:0}.opacity-40{opacity:0.4}</style>'
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  document.head.innerHTML = ''
  hidden = false
  os.matches = false
  delete document.documentElement.dataset.motion
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('BrowserLink idle', () => {
  it('is one labelled image', () => {
    show('idle')
    const image = find('[role="img"]')
    expect(image?.getAttribute('aria-label')).toBe('The extension is not in this browser yet')
    expect(host.querySelectorAll('[role="img"]')).toHaveLength(1)
  })

  it('loops forever, in a cycle of 2.6 to 3.2 seconds', () => {
    show('idle')
    expect(loop().repeat()).toBe(-1)
    const cycle = loop().duration() + loop().repeatDelay()
    expect(cycle).toBeGreaterThanOrEqual(2.6)
    expect(cycle).toBeLessThanOrEqual(3.2)
  })

  it('lifts the slot only once the pulse has reached it, then rests', () => {
    show('idle')
    const at = (seconds: number) => {
      loop().time(seconds)
      return {
        pulse: Number(gsap.getProperty(find('.link-pulse'), 'xPercent')),
        ring: Number(gsap.getProperty(find('.link-slot-ring'), 'opacity')),
        mark: Number(gsap.getProperty(find('.link-mark'), 'opacity')),
        scale: Number(gsap.getProperty(find('.link-mark'), 'scale'))
      }
    }
    const rest = { ring: 0, mark: 0.4, scale: 1 }
    let peak = 0
    for (let t = 0; t <= loop().duration(); t += 0.05) {
      const frame = at(t)
      // xPercent 0 is the pulse's leading edge touching the slot.
      if (frame.pulse < -1) expect(frame).toMatchObject(rest)
      peak = Math.max(peak, frame.mark)
    }
    expect(peak).toBeGreaterThan(0.6)
    expect(peak).toBeLessThanOrEqual(0.65)
    expect(at(loop().duration())).toMatchObject(rest)
  })

  it('keeps the lit dashes still while the pulse passes over them', () => {
    show('idle')
    for (const t of [0.2, 0.6, 1, 1.4]) {
      loop().time(t)
      const pulse = Number(gsap.getProperty(find('.link-pulse'), 'xPercent'))
      const dashes = Number(gsap.getProperty(find('.link-pulse-dashes'), 'xPercent'))
      expect(pulse + dashes).toBeCloseTo(0)
    }
  })

  it('parks while the tab is hidden', () => {
    show('idle')
    expect(loop().paused()).toBe(false)
    setHidden(true)
    expect(loop().paused()).toBe(true)
    setHidden(false)
    expect(loop().paused()).toBe(false)
  })

  it.each([
    ['the OS setting', () => { os.matches = true }],
    ['the in-app setting', () => { document.documentElement.dataset.motion = 'reduced' }]
  ])('holds the static frame under %s', (_name, reduce) => {
    reduce()
    show('idle')
    expect(animations()).toHaveLength(0)
    for (const part of ['.link-pulse', '.link-pulse-dashes', '.link-slot-ring']) {
      expect(find(part)?.hasAttribute('style')).toBe(false)
    }
    expect(find('.link-mark')?.style.opacity).toBe('')
    expect(find('.link-pulse')?.classList.contains('invisible')).toBe(true)
    expect(find('.link-slot-ring')?.classList.contains('opacity-0')).toBe(true)
  })

  it('leaves nothing running or listening after unmount', () => {
    const added = vi.spyOn(document, 'addEventListener')
    const removed = vi.spyOn(document, 'removeEventListener')
    show('idle')
    const mark = find('.link-mark')
    loop().time(1.2)
    expect(mark?.style.opacity).not.toBe('')
    act(() => root.render(null))
    expect(animations()).toHaveLength(0)
    expect(mark?.style.opacity).toBe('')
    expect(mark?.style.transform).toBe('')
    const listeners = (spy: typeof added | typeof removed) =>
      spy.mock.calls.filter(([type]) => type === 'visibilitychange').map(([, fn]) => fn)
    expect(listeners(added)).toHaveLength(1)
    expect(listeners(removed)).toEqual(listeners(added))
  })

  // failed and unverified don't animate, so any style left over is idle's.
  it.each(['failed', 'unverified'] as const)('hands %s a clean frame mid-cycle', (next) => {
    show('idle')
    loop().time(1.2)
    show(next)
    expect(animations()).toHaveLength(0)
    expect(host.innerHTML).toBe(staticFrame(next))
  })

  it('gives way to the linking runner mid-cycle', () => {
    show('idle')
    loop().time(1.2)
    show('linking')
    expect(find('.link-pulse')).toBeNull()
    expect(find('.link-slot-ring')).toBeNull()
    expect(gsap.getTweensOf(find('.link-runner'))).toHaveLength(1)
    expect(gsap.globalTimeline.getChildren(false, false, true)).toHaveLength(0)
    expect(LINK_ROUND_TRIP_MS).toBe(1_000)
  })
})
