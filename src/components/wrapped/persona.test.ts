import { describe, expect, it } from 'vitest'
import type { WrapPersonaId } from '@/lib/wrapped/types'
import { partsText } from './format'
import { PERSONA_COPY, personaEvidence } from './persona'
import { sampleWrap, tokenOnlyWrap } from './testWraps'

const IDS: WrapPersonaId[] = [
  'night-owl',
  'early-bird',
  'marathoner',
  'sprinter',
  'explorer',
  'loyalist',
  'token-burner',
  'newcomer'
]

describe('persona copy', () => {
  it('covers exactly the eight personas in the contract', () => {
    expect(Object.keys(PERSONA_COPY).sort()).toEqual([...IDS].sort())
  })

  it.each(IDS)('%s reads right on your own wrap and on someone else\'s', (id) => {
    const { headline, subtitle } = PERSONA_COPY[id]
    expect(headline.length).toBeGreaterThan(3)
    // The share card and the unfurl give the headline one line.
    expect(headline.length).toBeLessThanOrEqual(22)
    expect(subtitle).toMatch(/\.$/)
    expect(`${headline} ${subtitle}`).not.toMatch(/\u2014|\byour?\b|full year/i)
  })

  it('gives every persona its own headline', () => {
    expect(new Set(IDS.map((id) => PERSONA_COPY[id].headline)).size).toBe(IDS.length)
  })
})

describe('personaEvidence', () => {
  it.each(IDS)('%s has a number to show, even when its data is missing', (id) => {
    const bare = { ...tokenOnlyWrap(), tokens: null }
    for (const wrap of [sampleWrap(), tokenOnlyWrap(), bare]) {
      const { figure, label } = personaEvidence(id, wrap)
      expect(partsText(figure)).toMatch(/\d/)
      expect(partsText(figure)).not.toMatch(/NaN|Infinity/)
      expect(label).not.toBe('')
    }
  })

  it('shows the hour that made a night owl', () => {
    expect(partsText(personaEvidence('night-owl', sampleWrap()).figure)).toBe('11pm')
  })
})
