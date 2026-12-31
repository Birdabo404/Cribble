'use client'

// Plays a wrap: turns taps, swipes and keys into story actions, keeps the
// clock, the sound and the screen reader in step, and puts the right scene
// over the day field.

import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent
} from 'react'
import type { WrapData } from '@/lib/wrapped/types'
import { DayField } from './DayField'
import { buildField } from './fieldLayout'
import { DaysSlide } from './scenes/DaysSlide'
import { EntryScreen } from './scenes/EntryScreen'
import { PersonaSlide } from './scenes/PersonaSlide'
import { RankSlide } from './scenes/RankSlide'
import { ShareSlide } from './scenes/ShareSlide'
import { TimeSlide } from './scenes/TimeSlide'
import { TokensSlide } from './scenes/TokensSlide'
import { ToolsSlide } from './scenes/ToolsSlide'
import { buildSlides, describeSlide, SLIDE_MS, type SceneId } from './slides'
import { StoryChrome } from './StoryChrome'
import { HOLD_MS, initialStory, resolveKey, resolvePress, storyReducer } from './storyMachine'
import { useMotionReduced } from './useMotionReduced'
import { useSceneMotion } from './useSceneMotion'
import { useWrapSound } from './useWrapSound'

const CONTROLS = 'a, button, label, input, textarea, select, [role="button"]'

const onControl = (target: EventTarget | null) =>
  target instanceof Element && target.closest(CONTROLS) !== null

function useTabHidden() {
  const [hidden, setHidden] = useState(false)
  useEffect(() => {
    const sync = () => setHidden(document.hidden)
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [])
  return hidden
}

export function Story({
  data,
  isOwn,
  origin
}: {
  data: WrapData
  isOwn: boolean
  /** Public origin for links that leave the page. */
  origin: string
}) {
  const slides = useMemo(() => buildSlides(data), [data])
  const days = useMemo(() => buildField(data), [data])
  const [story, dispatch] = useReducer(storyReducer, slides.length, initialStory)
  const { index, paused, held, direction } = story
  const sound = useWrapSound()
  const reduced = useMotionReduced()
  const hidden = useTabHidden()

  const stageRef = useRef<HTMLElement>(null)
  const sceneRef = useRef<HTMLDivElement>(null)
  const slide = index < 0 ? null : slides[index]
  const scene: SceneId = slide ?? 'entry'
  const shown = useSceneMotion(sceneRef, scene, direction)

  const busiestNamed = shown !== 'entry' && slides.indexOf(shown) >= slides.indexOf('days')

  // Reduced motion also means the pages do not turn themselves.
  const holdMs = slide && !reduced ? SLIDE_MS[slide] : null
  const next = useCallback(() => dispatch({ type: 'next' }), [])
  const prev = useCallback(() => dispatch({ type: 'prev' }), [])
  const togglePause = useCallback(() => dispatch({ type: 'togglePause' }), [])

  const start = () => {
    // Inside the tap, which is what lets the browser play sound.
    sound.play()
    sound.cue('start')
    dispatch({ type: 'start' })
  }

  const heardRef = useRef<SceneId>('entry')
  useEffect(() => {
    if (!slide || heardRef.current === slide) return
    const opening = heardRef.current === 'entry'
    heardRef.current = slide
    if (slide === 'share') sound.finish()
    else sound.play()
    if (!opening) sound.cue(slide === 'persona' ? 'reveal' : 'turn')
  }, [slide, sound])

  // The pressed button may leave with its slide. Keep focus in the story.
  useEffect(() => {
    if (shown === 'entry') return
    if (document.activeElement === document.body || document.activeElement === null) {
      stageRef.current?.focus({ preventScroll: true })
    }
  }, [shown])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // The card pickers are radios: arrows move their selection.
      if (event.target instanceof HTMLInputElement) return
      const action = resolveKey({
        key: event.key,
        repeat: event.repeat,
        modified: event.metaKey || event.ctrlKey || event.altKey,
        onControl: onControl(event.target)
      })
      if (!action) return
      event.preventDefault()
      dispatch({ type: action })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const press = useRef<{
    id: number
    x: number
    y: number
    at: number
    held: boolean
    timer: number
  } | null>(null)
  const endPress = () => {
    const current = press.current
    if (!current) return null
    window.clearTimeout(current.timer)
    press.current = null
    dispatch({ type: 'hold', held: false })
    return current
  }
  useEffect(() => () => window.clearTimeout(press.current?.timer), [])

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (index < 0 || !event.isPrimary || event.button !== 0 || onControl(event.target)) return
    const current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      at: event.timeStamp,
      held: false,
      timer: window.setTimeout(() => {
        if (holdMs === null) return
        current.held = true
        dispatch({ type: 'hold', held: true })
      }, HOLD_MS)
    }
    press.current = current
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const onPointerUp = (event: ReactPointerEvent<HTMLElement>) => {
    if (press.current?.id !== event.pointerId) return
    const pressed = endPress()
    if (!pressed) return
    const box = event.currentTarget.getBoundingClientRect()
    const action = resolvePress({
      dx: event.clientX - pressed.x,
      dy: event.clientY - pressed.y,
      ms: Math.max(1, event.timeStamp - pressed.at),
      xRatio: (event.clientX - box.left) / box.width,
      held: pressed.held
    })
    if (action) dispatch({ type: action })
  }

  return (
    <main
      ref={stageRef}
      tabIndex={-1}
      aria-label={isOwn ? 'Your 2026 on Cribble' : `@${data.user.username}'s 2026 on Cribble`}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={endPress}
      className="ui-page relative h-[100dvh] touch-pan-y select-none overflow-hidden outline-none [-webkit-touch-callout:none]"
    >
      <DayField days={days} scene={shown} busiestNamed={busiestNamed} />

      <div className="mx-auto flex h-full max-w-[1160px] flex-col pb-[env(safe-area-inset-bottom)] pl-[max(20px,env(safe-area-inset-left))] pr-[max(20px,env(safe-area-inset-right))] pt-[calc(12px+env(safe-area-inset-top))]">
        <StoryChrome
          data={data}
          index={index}
          count={slides.length}
          holdMs={holdMs}
          hint={reduced && index === 0 ? 'Tap to continue' : null}
          running={!paused && !held && !hidden}
          paused={paused}
          dimmed={held}
          muted={sound.muted}
          onAdvance={next}
          onBack={prev}
          onForward={next}
          onTogglePause={togglePause}
          onToggleMuted={sound.toggleMuted}
        />
        <div ref={sceneRef} className="relative min-h-0 flex-1 pb-5 pt-5 md:pb-8 md:pt-6">
          <Scene
            id={shown}
            data={data}
            isOwn={isOwn}
            origin={origin}
            onStart={start}
            onRestart={() => dispatch({ type: 'restart' })}
          />
        </div>
      </div>

      <p aria-live="polite" className="sr-only">
        {slide && `${index + 1} of ${slides.length}. ${describeSlide(slide, data)}`}
      </p>
    </main>
  )
}

function Scene({
  id,
  data,
  isOwn,
  origin,
  onStart,
  onRestart
}: {
  id: SceneId
  data: WrapData
  isOwn: boolean
  origin: string
  onStart: () => void
  onRestart: () => void
}) {
  switch (id) {
    case 'entry':
      return <EntryScreen data={data} isOwn={isOwn} onStart={onStart} />
    case 'time':
      return <TimeSlide data={data} />
    case 'tools':
      return <ToolsSlide data={data} />
    case 'days':
      return <DaysSlide data={data} />
    case 'tokens':
      return <TokensSlide data={data} />
    case 'rank':
      return <RankSlide data={data} />
    case 'persona':
      return <PersonaSlide data={data} />
    case 'share':
      return <ShareSlide data={data} isOwn={isOwn} origin={origin} onRestart={onRestart} />
    default: {
      const exhaustive: never = id
      return exhaustive
    }
  }
}
