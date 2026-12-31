'use client'

// The share card: one component, four themes, four sizes. Rendered twice, as
// the live preview and at its true pixel size off screen, where html-to-image
// photographs it. Every length is a multiple of --u (one card pixel), so both
// are the same card.
//
// Static on purpose: no motion, no filters, plain img tags, and its own
// colors, so the picture never depends on the viewer's theme. The preview's
// build-in finds its targets by the card-* class names (useCardBuildIn).

import { forwardRef, useMemo, type CSSProperties, type ReactNode } from 'react'
import type { WrapData } from '@/lib/wrapped/types'
import { WrapAvatar } from '../WrapAvatar'
import {
  CARD_SPECS,
  fitText,
  layoutCard,
  pixelGrid,
  type Box,
  type CardSize
} from './cardLayout'
import { buildCard, type CardModel, type CardStat } from './cardModel'
import { mix, triplet, type CardTheme, type TilePaint } from './cardThemes'

const u = (px: number) => `calc(var(--u) * ${Math.round(px * 100) / 100})`

const at = (box: Box): CSSProperties => ({
  position: 'absolute',
  left: u(box.left),
  top: u(box.top),
  width: u(box.width),
  height: u(box.height)
})

const DISPLAY: CSSProperties = { fontWeight: 700, letterSpacing: '-0.045em', whiteSpace: 'nowrap' }

function Label({ size, children }: { size: number; children: ReactNode }) {
  return (
    <span
      className="block truncate font-data font-medium uppercase"
      style={{ fontSize: u(size), lineHeight: u(size * 1.3), letterSpacing: '0.08em' }}
    >
      {children}
    </span>
  )
}

function Display({
  text,
  size,
  counts = false,
  className = ''
}: {
  text: string
  size: number
  /** The build-in may count this up. */
  counts?: boolean
  className?: string
}) {
  return (
    <span
      data-value={counts ? text : undefined}
      className={`block font-display ${counts ? 'card-count' : ''} ${className}`}
      style={{ ...DISPLAY, fontSize: u(size), lineHeight: u(size * 0.92) }}
    >
      {text}
    </span>
  )
}

function Tile({
  box,
  paint,
  pad,
  children
}: {
  box: Box
  paint: TilePaint
  pad: number
  children: ReactNode
}) {
  return (
    <div
      className="card-tile flex flex-col justify-between"
      style={{
        ...at(box),
        padding: u(pad),
        borderRadius: u(28),
        background: paint.fill,
        color: paint.ink,
        overflow: 'hidden'
      }}
    >
      {children}
    </div>
  )
}

export const ShareCard = forwardRef<
  HTMLDivElement,
  { data: WrapData; theme: CardTheme; size: CardSize; host: string; unit?: string }
>(function ShareCard({ data, theme, size, host, unit = '1px' }, ref) {
  const card = useMemo(() => buildCard(data), [data])
  const boxes = useMemo(() => layoutCard(size, card), [size, card])
  const spec = CARD_SPECS[size.id]
  const { label, pad } = spec

  const root = {
    '--u': unit,
    // The avatar's monogram reads these.
    '--ui-raised': triplet(theme.tiles.lead.fill),
    '--ui-ink': triplet(theme.tiles.lead.ink),
    position: 'relative',
    width: u(size.width),
    height: u(size.height),
    overflow: 'hidden',
    background: theme.ground,
    color: theme.groundInk
  } as CSSProperties

  // The lead is drawn first, and no other number may outgrow it.
  let largest = Infinity
  const stat = (item: CardStat, extra?: ReactNode, taken = { width: 0, height: 0 }) => {
    const box = boxes[item.slot]
    if (!box) return null
    const noteRoom = item.note ? label * 1.5 : 0
    const width = box.width - pad * 2 - taken.width
    const height = box.height - pad * 2 - label * 1.3 - noteRoom - pad * 0.4 - taken.height
    const numeral = fitText(item.value, width, Math.min(height * 1.08, largest))
    if (item.slot === 'lead') largest = numeral
    return (
      <Tile key={item.slot} box={box} paint={theme.tiles[item.slot]} pad={pad}>
        <Label size={label}>{item.label}</Label>
        {extra}
        <div>
          <Display text={item.value} size={numeral} counts />
          {item.note && (
            <span
              className="block truncate font-medium"
              style={{ marginTop: u(label * 0.3), fontSize: u(label), lineHeight: u(label * 1.2) }}
            >
              {item.note}
            </span>
          )}
        </div>
      </Tile>
    )
  }

  const avatar = spec.header * 0.82
  const monthsWidth = boxes.lead ? boxes.lead.width * 0.3 : 0

  return (
    <div ref={ref} style={root}>
      <span
        aria-hidden
        className="font-display"
        style={{
          ...DISPLAY,
          position: 'absolute',
          left: 0,
          right: 0,
          top: u(spec.year.top),
          textAlign: 'center',
          fontSize: u(spec.year.size),
          lineHeight: 1,
          color: 'transparent',
          WebkitTextStroke: `${u(5)} ${theme.outline}`
        }}
      >
        2026
      </span>

      <div className="flex items-center" style={{ ...at(boxes.header), gap: u(label) }}>
        <WrapAvatar user={card.user} size={u(avatar)} />
        <div className="min-w-0 flex-1">
          <Display text="My 2026" size={spec.header * 0.46} />
          <span
            className="block truncate font-medium"
            style={{ marginTop: u(4), fontSize: u(label * 1.1), lineHeight: u(label * 1.5) }}
          >
            @{card.user.username}
          </span>
        </div>
        {card.standing && (
          <span
            className="shrink-0 whitespace-nowrap font-display"
            style={{
              borderRadius: u(999),
              padding: `${u(label * 0.45)} ${u(label * 0.95)}`,
              background: theme.groundInk,
              color: theme.ground,
              fontWeight: 700,
              fontSize: u(label * 1.25),
              lineHeight: u(label * 1.5),
              letterSpacing: '-0.02em'
            }}
          >
            {card.standing}
          </span>
        )}
      </div>

      {stat(
        card.lead,
        card.months.length > 0 && (
          <Months
            months={card.months}
            ink={theme.tiles.lead.ink}
            label={label}
            pad={pad}
            width={monthsWidth}
          />
        ),
        { width: card.months.length > 0 ? monthsWidth + pad : 0, height: 0 }
      )}
      {card.streak &&
        stat(
          card.streak,
          <Dots days={card.streak.days} ink={theme.tiles.streak.ink} label={label} />,
          { width: 0, height: label * 1.5 }
        )}
      {card.stats.map((item) => stat(item))}

      {boxes.tools && (
        <Tile box={boxes.tools} paint={theme.tiles.tools} pad={pad}>
          {card.tools ? (
            <Tools tools={card.tools} theme={theme} label={label} narrow={size.id === 'x'} />
          ) : (
            <Stack stack={card.stack} box={boxes.tools} label={label} pad={pad} />
          )}
        </Tile>
      )}

      {boxes.persona && card.persona && (
        <div
          className="card-tile flex items-center justify-between"
          style={{
            ...at(boxes.persona),
            borderRadius: u(999),
            border: `${u(3)} solid ${theme.groundInk}`,
            padding: `0 ${u(pad * 1.4)}`,
            background: theme.ground
          }}
        >
          <Label size={label}>Persona</Label>
          <Display
            text={card.persona}
            size={fitText(card.persona, boxes.persona.width * 0.66, spec.persona * 0.52)}
          />
        </div>
      )}

      {boxes.days && (
        <Tile box={boxes.days} paint={theme.tiles.days} pad={pad * 0.8}>
          <Pixels days={card.days} box={boxes.days} pad={pad * 0.8} theme={theme} />
        </Tile>
      )}

      <div
        className="flex items-center justify-between font-medium"
        style={{ ...at(boxes.footer), fontSize: u(label), gap: u(label) }}
      >
        <span className="flex shrink-0 items-center" style={{ gap: u(label * 0.5) }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- html-to-image needs a plain img */}
          <img
            src="/brand/cribble-mark-tile.png"
            alt=""
            style={{ width: u(spec.footer * 0.8), height: u(spec.footer * 0.8), borderRadius: u(9) }}
          />
          {host}
        </span>
        <span className="truncate">@{card.user.username}</span>
      </div>
    </div>
  )
})

/** Bars for the months, in the corner the numeral leaves free. */
function Months({
  months,
  ink,
  label,
  pad,
  width
}: {
  months: CardModel['months']
  ink: string
  label: number
  pad: number
  width: number
}) {
  const small = label * 0.75
  return (
    <div
      className="flex items-end"
      style={{
        position: 'absolute',
        right: u(pad),
        top: u(pad),
        bottom: u(pad),
        width: u(width),
        gap: u(months.length > 8 ? 5 : 8)
      }}
    >
      {months.map((month) => (
        <div key={month.name} className="flex h-full min-w-0 flex-1 flex-col justify-end">
          <div className="relative min-h-0 flex-1">
            <div
              className="card-bar absolute inset-x-0 bottom-0"
              style={{
                height: `${Math.max(3, month.share * 100)}%`,
                borderRadius: u(4),
                background: ink,
                transformOrigin: '50% 100%'
              }}
            />
          </div>
          <span
            className="block text-center font-data font-medium"
            style={{ marginTop: u(8), fontSize: u(small), lineHeight: u(small * 1.2) }}
          >
            {month.name[0]}
          </span>
        </div>
      ))}
    </div>
  )
}

const MOST_DOTS = 14

/** Two weeks of dots, lit for as long as the streak lasted. */
function Dots({ days, ink, label }: { days: number; ink: string; label: number }) {
  const dot = label * 0.46
  return (
    <div className="flex justify-between">
      {Array.from({ length: MOST_DOTS }, (_, i) => (
        <span
          key={i}
          className="card-pixel"
          style={{
            width: u(dot),
            height: u(dot),
            borderRadius: '50%',
            background: i < days ? ink : 'transparent',
            boxShadow: `inset 0 0 0 ${u(2.5)} ${ink}`
          }}
        />
      ))}
    </div>
  )
}

function Tools({
  tools,
  theme,
  label,
  narrow
}: {
  tools: NonNullable<CardModel['tools']>
  theme: CardTheme
  label: number
  narrow: boolean
}) {
  return (
    <>
      <div className="flex items-center justify-between" style={{ gap: u(label) }}>
        <Label size={label}>Tools</Label>
        <Display text={tools.top} size={fitText(tools.top, 420, label * 1.8)} />
      </div>
      <div
        className="card-split flex"
        style={{ height: u(label * 1.9), gap: u(5), transformOrigin: '0 50%' }}
      >
        {tools.items.map((tool, i) => (
          <span
            key={tool.name}
            style={{ flex: `${tool.share} 0 0`, borderRadius: u(6), background: theme.segments[i] }}
          />
        ))}
        {tools.rest > 0.01 && (
          <span style={{ flex: `${tools.rest} 0 0`, borderRadius: u(6), background: theme.segmentRest }} />
        )}
      </div>
      <div
        className="grid"
        style={{
          gridTemplateColumns: `repeat(${narrow ? 3 : 5}, minmax(0, 1fr))`,
          columnGap: u(label * 0.7),
          rowGap: u(label * 0.4)
        }}
      >
        {tools.items.map((tool, i) => (
          <div key={tool.name} className="min-w-0" style={{ fontSize: u(label), lineHeight: u(label * 1.3) }}>
            <span className="flex items-center" style={{ gap: u(label * 0.4) }}>
              <span
                className="shrink-0"
                style={{
                  width: u(label * 0.62),
                  height: u(label * 0.62),
                  borderRadius: u(4),
                  background: theme.segments[i]
                }}
              />
              <span className="truncate font-medium">{tool.name}</span>
            </span>
            <span className="block font-data font-semibold">{tool.text}</span>
          </div>
        ))}
      </div>
    </>
  )
}

function Stack({
  stack,
  box,
  label,
  pad
}: {
  stack: CardModel['stack']
  box: Box
  label: number
  pad: number
}) {
  // Side by side where there is room, one above the other in the narrow column.
  const narrow = box.width < 800
  const inner = { width: box.width - pad * 2, height: box.height - pad * 2 }
  const share = (room: number) => (room - pad * (stack.length - 1)) / stack.length
  const width = narrow ? inner.width : share(inner.width)
  const height = (narrow ? share(inner.height) : inner.height) - label * 2
  // One size for both, so neither outranks the other.
  const size = Math.min(...stack.map((item) => fitText(item.value, width, Math.min(height, narrow ? 76 : 88))))
  return (
    <div className={`flex h-full ${narrow ? 'flex-col justify-between' : ''}`} style={{ gap: u(pad) }}>
      {stack.map((item) => (
        <div key={item.label} className={`flex min-w-0 flex-col ${narrow ? '' : 'flex-1 justify-between'}`}>
          <Label size={label}>{item.label}</Label>
          <div style={{ marginTop: u(label * 0.5) }}>
            <Display text={item.value} size={size} />
          </div>
        </div>
      ))}
    </div>
  )
}

/** Lifts the ordinary days, which one huge day would otherwise leave muddy. */
const heat = (share: number) => 0.4 + 0.6 * Math.sqrt(share)

/** Every tracked day as one pixel, running down and then across. */
function Pixels({
  days,
  box,
  pad,
  theme
}: {
  days: number[]
  box: Box
  pad: number
  theme: CardTheme
}) {
  const width = box.width - pad * 2
  const height = box.height - pad * 2
  const grid = pixelGrid(days.length, width, height)
  const gap = Math.min(6, grid.cell.width * 0.16)
  const top = (height - grid.cell.height * grid.rows) / 2
  return (
    <div className="relative h-full w-full">
      {days.map((share, i) => (
        <span
          key={i}
          className="card-pixel"
          style={{
            ...at({
              left: Math.floor(i / grid.rows) * grid.cell.width + gap / 2,
              top: top + (i % grid.rows) * grid.cell.height + gap / 2,
              width: grid.cell.width - gap,
              height: grid.cell.height - gap
            }),
            borderRadius: u(Math.min(5, grid.cell.width * 0.2)),
            background: share > 0 ? mix(theme.heatLow, theme.heatHigh, heat(share)) : theme.heatLow
          }}
        />
      ))}
    </div>
  )
}
