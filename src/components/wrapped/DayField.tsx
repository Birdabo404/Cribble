'use client'

// The marks behind every slide. A slide says where they go by rendering an
// empty <FieldSlot kind="...">; this measures it and moves the same marks
// there. With no slot on screen they lie flat along the bottom edge.
//
// Marks only ever move by transform and opacity: each is one 10px square,
// scaled into its bar, cell or spoke.

import { memo, useRef, useState } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { CRIBBLE_EASE, welcomeMotionReduced } from '@/components/welcome/welcomeMotion'
import {
  arrange,
  type Arrangement,
  type FieldDay,
  type FieldKind,
  type FieldLabel,
  type Pose,
  type Rect
} from './fieldLayout'

const MARK_PX = 10
const REST_BAND = 6
const REST_OPACITY = 0.4

export function FieldSlot({ kind, className = '' }: { kind: FieldKind; className?: string }) {
  return <div aria-hidden data-field-slot={kind} className={className} />
}

const isFieldKind = (value: string | undefined): value is FieldKind =>
  value === 'ring' ||
  value === 'skyline' ||
  value === 'calendar' ||
  value === 'wave' ||
  value === 'line'

/** Layout position inside `stage`. Offsets, not getBoundingClientRect: the
 *  slot's parents may be mid-entrance, and a transform must not skew this. */
function rectWithin(el: HTMLElement, stage: HTMLElement): Rect {
  let left = 0
  let top = 0
  let node: HTMLElement | null = el
  while (node && node !== stage) {
    left += node.offsetLeft
    top += node.offsetTop
    node = node.offsetParent as HTMLElement | null
  }
  return { left, top, width: el.offsetWidth, height: el.offsetHeight }
}

function measure(stage: HTMLElement, days: FieldDay[]): Arrangement {
  const slot = stage.querySelector<HTMLElement>('[data-field-slot]')
  const kind = slot?.dataset.fieldSlot
  if (slot && isFieldKind(kind)) return arrange(kind, days, rectWithin(slot, stage))
  const resting = arrange('line', days, {
    left: 0,
    top: stage.offsetHeight - REST_BAND * 2,
    width: stage.offsetWidth,
    height: REST_BAND
  })
  return {
    ...resting,
    poses: resting.poses.map((pose) => ({ ...pose, opacity: pose.opacity * REST_OPACITY }))
  }
}

const transformOf = (pose: Pose) => ({
  x: pose.cx - MARK_PX / 2,
  y: pose.cy - MARK_PX / 2,
  rotation: pose.rotation,
  scaleX: pose.w / MARK_PX,
  scaleY: pose.h / MARK_PX,
  opacity: pose.opacity
})

/** The pose slid down to where the mark starts, for growing out of it. */
const atFoot = (pose: Pose): Pose => {
  const turn = (pose.rotation * Math.PI) / 180
  return {
    ...pose,
    cx: pose.cx - (Math.sin(turn) * pose.h) / 2,
    cy: pose.cy + (Math.cos(turn) * pose.h) / 2
  }
}

const Marks = memo(function Marks({ days, named }: { days: FieldDay[]; named: boolean }) {
  return (
    <>
      {days.map((day) => (
        <span
          key={day.date}
          className={`day-mark absolute left-0 top-0 h-[10px] w-[10px] opacity-0 ${day.active ? 'bg-ui-accent' : 'bg-ui-line-strong'}`}
        >
          {day.busiest && (
            <span
              className={`absolute inset-0 bg-ui-ink transition-opacity duration-300 ease-out ${named ? '' : 'opacity-0'}`}
            />
          )}
        </span>
      ))}
    </>
  )
})

const LABEL_SHIFT: Record<FieldLabel['align'], string> = {
  start: '',
  center: '-translate-x-1/2',
  end: '-translate-x-full'
}

export function DayField({
  days,
  scene,
  busiestNamed
}: {
  days: FieldDay[]
  /** Changes whenever a different slide is on screen. */
  scene: string
  /** The busiest day stands out once the story has said which one it is. */
  busiestNamed: boolean
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const placedRef = useRef(false)
  const [labels, setLabels] = useState<{ scene: string; items: FieldLabel[] }>({ scene, items: [] })

  useGSAP(
    () => {
      // The parent, read from our own node: a ref owned by the parent is not
      // attached yet when this first runs.
      const root = rootRef.current
      const stage = root?.parentElement
      if (!stage || !root || days.length === 0) return
      const marks = gsap.utils.toArray<HTMLElement>('.day-mark', root)

      const settle = () => {
        const next = measure(stage, days)
        setLabels({ scene, items: next.labels })
        gsap.killTweensOf(marks)
        gsap.set(marks, { ...perMark(next.poses) })
      }

      const next = measure(stage, days)
      setLabels({ scene, items: next.labels })

      if (welcomeMotionReduced()) {
        gsap.killTweensOf(marks)
        gsap.set(marks, { ...perMark(next.poses) })
        gsap.fromTo(root, { opacity: 0 }, { opacity: 1, duration: 0.15, ease: 'none' })
      } else {
        if (!placedRef.current) {
          // First sight: every mark grows outward from its foot, in date order.
          gsap.set(marks, { ...perMark(next.poses.map(atFoot)), scaleY: 0, opacity: 0 })
        }
        gsap.to(marks, {
          ...perMark(next.poses),
          duration: placedRef.current ? 0.85 : 0.7,
          ease: CRIBBLE_EASE,
          stagger: { amount: placedRef.current ? 0.22 : 0.9 },
          overwrite: true
        })
      }
      placedRef.current = true

      // The first callback is the size just measured; later ones are resizes.
      let first = true
      const observer = new ResizeObserver(() => {
        if (first) first = false
        else settle()
      })
      observer.observe(stage)
      return () => observer.disconnect()
    },
    { scope: rootRef, dependencies: [scene, days] }
  )

  // Labels render a beat after they are measured, so their fade is its own
  // effect. A resize moves them without fading again.
  const labelled = labels.scene === scene && labels.items.length > 0
  useGSAP(
    () => {
      if (!labelled || welcomeMotionReduced()) return
      gsap.fromTo(
        '.field-label',
        { opacity: 0 },
        { opacity: 1, duration: 0.4, delay: 0.55, ease: 'none' }
      )
    },
    { scope: rootRef, dependencies: [scene, labelled] }
  )

  return (
    <div ref={rootRef} aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <Marks days={days} named={busiestNamed} />
      {labelled &&
        labels.items.map((label) => (
          <span
            key={`${label.text}-${label.x}-${label.y}`}
            className={`absolute left-0 top-0 whitespace-nowrap text-[13px] leading-5 text-ui-ink-3 ${LABEL_SHIFT[label.align]}`}
            style={{ left: label.x, top: label.y }}
          >
            {/* The fade lives on its own element: the shift above is a transform. */}
            <span className="field-label block">{label.text}</span>
          </span>
        ))}
    </div>
  )
}

/** One GSAP vars object whose values are looked up per mark. */
function perMark(poses: Pose[]) {
  const targets = poses.map(transformOf)
  return {
    x: (i: number) => targets[i].x,
    y: (i: number) => targets[i].y,
    rotation: (i: number) => targets[i].rotation,
    scaleX: (i: number) => targets[i].scaleX,
    scaleY: (i: number) => targets[i].scaleY,
    opacity: (i: number) => targets[i].opacity
  }
}
