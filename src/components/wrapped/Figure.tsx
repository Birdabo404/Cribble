// The centerpiece numeral. Digits are 0-9 strips parked by translateY, the
// same reel as the welcome rank reveal; useSceneMotion rolls them in.

import type { CSSProperties } from 'react'
import { partsText, type FigurePart } from './format'

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']
const UNIT_SCALE = 0.46
/** Space Grotesk tabular digits run about this wide, in em. */
const DIGIT_EM = 0.63

/** Width of the whole figure in em, so it can be sized to fit one line. */
export function figureWidth(parts: FigurePart[]): number {
  return parts.reduce((total, { value, unit }, i) => {
    const digits = [...value].reduce((sum, char) => sum + (/[.,]/.test(char) ? 0.3 : DIGIT_EM), 0)
    return total + digits + (unit?.length ?? 0) * 0.66 * UNIT_SCALE + (i > 0 ? 0.2 : 0)
  }, 0)
}

export function Figure({
  parts,
  max = 176,
  room = '100vw - 40px',
  className = ''
}: {
  parts: FigurePart[]
  /** Largest size in px. */
  max?: number
  /** CSS length the figure must fit inside. */
  room?: string
  className?: string
}) {
  const style: CSSProperties = {
    fontSize: `min(${max}px, 23vh, calc((${room}) / ${figureWidth(parts).toFixed(2)}))`
  }
  return (
    <span
      className={`flex items-baseline whitespace-nowrap font-display font-semibold tabular-nums leading-none tracking-[-0.03em] text-ui-ink ${className}`}
      style={style}
    >
      <span className="sr-only">{partsText(parts)}</span>
      {parts.map((part, i) => (
        <span key={i} aria-hidden className={`flex items-baseline ${i > 0 ? 'ml-[0.16em]' : ''}`}>
          {[...part.value].map((char, at) =>
            /\d/.test(char) ? <Reel key={at} digit={char} /> : <span key={at}>{char}</span>
          )}
          {part.unit && (
            <span className="ml-[0.06em] text-ui-ink-3" style={{ fontSize: `${UNIT_SCALE}em` }}>
              {part.unit}
            </span>
          )}
        </span>
      ))}
    </span>
  )
}

function Reel({ digit }: { digit: string }) {
  return (
    <span className="relative inline-block overflow-hidden">
      {/* Holds the digit's width and baseline; the strip lies over it. */}
      <span className="invisible">{digit}</span>
      <span
        data-digit={digit}
        className="wrap-reel absolute inset-x-0 top-0 block text-center"
        style={{ transform: `translateY(-${Number(digit) * 10}%)` }}
      >
        {DIGITS.map((d) => (
          <span key={d} className="block h-[1em] leading-none">
            {d}
          </span>
        ))}
      </span>
    </span>
  )
}
