'use client'

// The PIN beat's practice toolbar: the card becomes a browser window whose
// buttons work. The user makes the same clicks they are about to make for
// real, and the mark lands in the toolbar when they get there. Which clicks
// those are is toolbarSim.ts; this draws them.
//
// Moves are transform and opacity only. Reduced motion lands every state on
// its final frame.
import { useRef, useState } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { LiquidMark } from '@/components/brand/LiquidMark'
import { IconCog, IconCube, IconPin, IconPuzzle } from '@/components/welcome/icons'
import {
  clickToolbar,
  pinStepIndex,
  type PinRecipe,
  type PinState,
  type PinTarget
} from '@/components/welcome/toolbarSim'
import {
  CRIBBLE_EASE,
  CRIBBLE_SPRING,
  welcomeMotionReduced
} from '@/components/welcome/welcomeMotion'

export function ToolbarSim({
  recipe,
  onPinned
}: {
  recipe: PinRecipe
  onPinned: () => void
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<PinState>('closed')
  // Where the mark sat in the menu row when it was pinned; it flies to the
  // toolbar from here.
  const launchedFromRef = useRef<DOMRect | null>(null)

  const next = recipe.steps[pinStepIndex(state, recipe)] ?? null
  const menuOpen = state === 'menu' || state === 'options'

  const click = (target: PinTarget) => {
    const after = clickToolbar(state, target, recipe)
    if (after === state) return
    if (after === 'pinned') {
      launchedFromRef.current =
        rootRef.current?.querySelector('.sim-row-mark')?.getBoundingClientRect() ?? null
      onPinned()
    }
    setState(after)
  }

  useGSAP(
    () => {
      if (welcomeMotionReduced()) return
      if (state === 'menu' || state === 'options') {
        gsap.fromTo(
          state === 'menu' ? '.sim-menu' : '.sim-options',
          { autoAlpha: 0, scale: 0.95, y: -6 },
          { autoAlpha: 1, scale: 1, y: 0, duration: 0.22, ease: CRIBBLE_EASE }
        )
      }
      // The ring closes in on the button to press next, once.
      gsap.fromTo(
        '.sim-ring',
        { scale: 1.6, autoAlpha: 0 },
        { scale: 1, autoAlpha: 1, duration: 0.45, delay: 0.1, ease: CRIBBLE_EASE }
      )
      if (state !== 'pinned') return
      const mark = rootRef.current?.querySelector('.sim-mark')
      if (!mark) return
      const to = mark.getBoundingClientRect()
      const from = launchedFromRef.current
      gsap.fromTo(
        mark,
        from
          ? { x: from.left - to.left, y: from.top - to.top }
          : { scale: 0.6, autoAlpha: 0 },
        { x: 0, y: 0, scale: 1, autoAlpha: 1, duration: 0.55, ease: CRIBBLE_SPRING }
      )
    },
    { scope: rootRef, dependencies: [state] }
  )

  const MenuGlyph = recipe.glyph === 'cube' ? IconCube : IconPuzzle
  const usesCog = recipe.steps.some((step) => step.target === 'cog')

  return (
    <div
      ref={rootRef}
      role="group"
      aria-label="Practice browser toolbar"
      className="relative h-[248px] overflow-hidden rounded-t-[15px] bg-ui-raised"
    >
      <div className="flex h-10 items-end px-3" aria-hidden>
        <span className="flex h-8 w-[168px] items-center gap-2 rounded-t-[10px] bg-ui-surface px-3 text-[12px] text-ui-ink-2">
          <LiquidMark size={14} still />
          Cribble
        </span>
      </div>

      <div className="flex h-[52px] items-center border-b border-ui-line bg-ui-surface pl-3 pr-2">
        <span
          aria-hidden
          className="flex h-8 min-w-0 flex-1 items-center rounded-full bg-ui-raised px-3.5 text-[13px] text-ui-ink-2"
        >
          <span className="truncate">cribble.dev/welcome</span>
        </span>
        <span className="ml-1 flex h-11 w-9 shrink-0 items-center justify-center">
          {state === 'pinned' && (
            <span className="sim-mark flex">
              <LiquidMark size={20} still />
            </span>
          )}
        </span>
        <SimButton
          label={recipe.glyph === 'cube' ? 'Extensions, cube icon' : 'Extensions, puzzle icon'}
          expanded={menuOpen}
          wanted={next?.target === 'menu'}
          onClick={() => click('menu')}
        >
          <MenuGlyph size={18} />
        </SimButton>
        <span aria-hidden className="ml-1 h-6 w-6 rounded-full bg-ui-line-strong/60" />
        <span aria-hidden className="ml-1 flex h-8 w-6 flex-col items-center justify-center gap-[3px]">
          <span className="h-[3px] w-[3px] rounded-full bg-ui-ink-3" />
          <span className="h-[3px] w-[3px] rounded-full bg-ui-ink-3" />
          <span className="h-[3px] w-[3px] rounded-full bg-ui-ink-3" />
        </span>
      </div>

      <div className="flex h-[156px] items-center bg-ui-ground pl-5 sm:pl-6">
        <p
          key={next?.label ?? 'pinned'}
          role="status"
          className={`ui-rise text-[17px] font-semibold leading-6 tracking-[-0.01em] text-ui-ink ${
            menuOpen ? 'max-w-[84px] sm:max-w-[280px]' : ''
          }`}
        >
          {next?.label ?? 'Pinned to the toolbar'}
        </p>
      </div>

      {menuOpen && (
        <div className="sim-menu absolute right-12 top-[84px] w-[216px] origin-top-right rounded-xl border border-ui-line-strong bg-ui-surface p-1.5 shadow-[0_12px_28px_rgb(0_0_0/0.28)] sm:w-[256px]">
          <p className="px-2.5 pb-1 pt-1 text-[13px] leading-5 text-ui-ink-2">Extensions</p>
          <OtherExtension />
          <div className="flex h-11 items-center gap-3 pl-2.5">
            <span className="sim-row-mark flex">
              <LiquidMark size={20} still />
            </span>
            <span className="text-[14px] text-ui-ink">Cribble</span>
            <span className="ml-auto">
              {usesCog ? (
                <SimButton
                  label="Menu for Cribble"
                  expanded={state === 'options'}
                  wanted={next?.target === 'cog'}
                  onClick={() => click('cog')}
                >
                  <IconCog size={17} />
                </SimButton>
              ) : (
                <SimButton
                  label="Pin Cribble"
                  wanted={next?.target === 'pin'}
                  onClick={() => click('pin')}
                >
                  <IconPin size={17} />
                </SimButton>
              )}
            </span>
          </div>
          {state === 'options' && (
            <div className="sim-options absolute right-1.5 top-[104px] w-[180px] origin-top-right rounded-[10px] border border-ui-line-strong bg-ui-raised p-1">
              <button
                type="button"
                onClick={() => click('pin')}
                className="ui-press flex h-11 w-full items-center rounded-md px-3 text-left text-[14px] text-ui-ink"
              >
                Pin to Toolbar
                <span className="sim-ring absolute inset-0 rounded-md border-2 border-ui-accent" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** A toolbar button. The ring marks the one to press next. */
function SimButton({
  label,
  wanted,
  expanded,
  onClick,
  children
}: {
  label: string
  wanted: boolean
  expanded?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={expanded}
      onClick={onClick}
      className={`ui-press ui-icon-btn ${wanted ? 'text-ui-ink' : ''}`}
    >
      {wanted && (
        <span className="sim-ring absolute inset-1 rounded-[8px] border-2 border-ui-accent" />
      )}
      {children}
    </button>
  )
}

/** Company for Cribble in the menu, so finding the right row is part of it. */
function OtherExtension() {
  return (
    <div className="flex h-8 items-center gap-3 px-2.5" aria-hidden>
      <span className="h-5 w-5 rounded-md bg-ui-raised" />
      <span className="h-2 w-24 rounded-full bg-ui-raised" />
    </div>
  )
}
