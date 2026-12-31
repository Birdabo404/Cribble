import type { CSSProperties } from 'react'
import type { WrapData } from '@/lib/wrapped/types'
import { FieldSlot } from '../DayField'
import { Figure } from '../Figure'
import { PERSONA_COPY, personaEvidence } from '../persona'

export const RING_STAGE =
  '[--ring:min(100vw-40px,50dvh)] md:[--ring:min(46vw,68dvh,560px)]'

export function PersonaSlide({ data }: { data: WrapData }) {
  if (!data.persona) return null
  const { headline, subtitle } = PERSONA_COPY[data.persona]
  const evidence = personaEvidence(data.persona, data)
  const ring: CSSProperties = { width: 'var(--ring)', height: 'var(--ring)' }

  return (
    <div
      className={`flex h-full flex-col items-center justify-evenly pb-2 md:grid md:grid-cols-[auto_minmax(0,1fr)] md:items-center md:gap-16 ${RING_STAGE}`}
    >
      <div className="relative flex items-center justify-center" style={ring}>
        <FieldSlot kind="ring" className="absolute inset-0" />
        <div className="flex flex-col items-center text-center">
          <Figure parts={evidence.figure} max={88} room="var(--ring) * 0.38" />
          <span className="wrap-enter mt-1 max-w-[calc(var(--ring)*0.4)] text-[13px] leading-5 text-ui-ink-2">
            {evidence.label}
          </span>
        </div>
      </div>
      <div className="max-w-[440px] text-center md:text-left">
        <h2 className="wrap-enter font-serif text-[48px] font-normal leading-[1.02] tracking-[-0.01em] text-ui-ink [text-wrap:balance] md:text-[80px]">
          {headline}
        </h2>
        <p className="wrap-enter ui-body mt-4">{subtitle}</p>
      </div>
    </div>
  )
}
