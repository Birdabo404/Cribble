'use client'

// Animation stage budget. Pages that mount many always-animating scenes
// (shop cards, plated leaderboard rows, the billboard) would otherwise run
// every one of them forever — including the ones far below the fold.
// One shared IntersectionObserver flips `data-offstage` on scene roots as
// they enter/leave the stage; CSS pauses the animations under
// `[data-offstage]`. Paused — not removed — so a returning scene resumes
// mid-loop instead of restarting.
//
// SSR/hydration contract: roots render `data-offstage` PRESENT in their
// JSX, so the server markup and the client's first render agree, and
// below-fold scenes never run a first-frame animation burst. After
// hydration only the observer touches the attribute; React never diffs it
// again because the JSX value stays constant.

import { useEffect, type RefObject } from 'react'

export const OFFSTAGE_ATTR = 'data-offstage'

// One module-level observer per rootMargin, shared by every scene root that
// asks for it and created lazily on first client use (module scope must
// stay SSR-safe). The document viewport root covers both axes: a shelf
// card clipped away by its horizontal scroller has no viewport
// intersection either, so no per-scroller observers are needed.
const stageObservers = new Map<string, IntersectionObserver>()

/** Wakes scenes just before they scroll into view. */
const STAGE_MARGIN = '150px'

function getStageObserver(rootMargin: string): IntersectionObserver {
  let observer = stageObservers.get(rootMargin)
  if (!observer) {
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) entry.target.removeAttribute(OFFSTAGE_ATTR)
          else entry.target.setAttribute(OFFSTAGE_ATTR, '')
        }
      },
      { rootMargin }
    )
    stageObservers.set(rootMargin, observer)
  }
  return observer
}

/** Imperative form for owners that hold elements through ref callbacks
 * rather than a single RefObject. Returns the detach function. */
export function observeOffstage(el: Element, rootMargin = STAGE_MARGIN): () => void {
  const observer = getStageObserver(rootMargin)
  observer.observe(el)
  return () => observer.unobserve(el)
}

/** Scene roots call this with their root ref (and render `data-offstage`
 * in JSX — see the SSR contract above); the shared observer then owns the
 * attribute for the element's whole mounted life. */
export function useOnStage(ref: RefObject<HTMLElement>) {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    return observeOffstage(el)
  }, [ref])
}
