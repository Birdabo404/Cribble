import { compactTokens, durationParts, hourLabel, percent, type FigurePart } from './format'
import type { WrapData, WrapPersonaId } from '@/lib/wrapped/types'

export interface PersonaCopy {
  headline: string
  /** Written without "you", so it reads right on someone else's wrap too. */
  subtitle: string
}

export const PERSONA_COPY: Record<WrapPersonaId, PersonaCopy> = {
  'night-owl': {
    headline: 'The Night Shift',
    subtitle: 'The busiest hour lands after most people have logged off.'
  },
  'early-bird': {
    headline: 'First Light',
    subtitle: 'The real work is done before the first meeting starts.'
  },
  marathoner: {
    headline: 'The Long Haul',
    subtitle: 'Sits down once, gets up when it is finished.'
  },
  sprinter: {
    headline: 'In and Out',
    subtitle: 'Short sessions, quick answers, tab closed.'
  },
  explorer: {
    headline: 'The Wanderer',
    subtitle: 'No fixed routine, and plenty of ground covered.'
  },
  loyalist: {
    headline: 'The Regular',
    subtitle: 'Found the right tool and stopped looking.'
  },
  'token-burner': {
    headline: 'The Furnace',
    subtitle: 'Tokens go in, work comes out.'
  },
  newcomer: {
    headline: 'Just Getting Started',
    subtitle: 'Early days on the board, with the good part still ahead.'
  }
}

export interface PersonaEvidence {
  figure: FigurePart[]
  label: string
}

/** The one number that earned the persona, shown inside the ring. */
export function personaEvidence(id: WrapPersonaId, data: WrapData): PersonaEvidence {
  const { totals, peakHour, tokens, topTools } = data
  const activeDays: PersonaEvidence = {
    figure: [{ value: String(totals.activeDays) }],
    label: totals.activeDays === 1 ? 'active day' : 'active days'
  }
  switch (id) {
    case 'night-owl':
    case 'early-bird':
      return peakHour === null
        ? activeDays
        : { figure: [hourLabel(peakHour)], label: 'peak hour' }
    case 'marathoner':
    case 'sprinter':
      return totals.sessions === 0
        ? activeDays
        : { figure: durationParts(totals.activeMs / totals.sessions), label: 'average session' }
    case 'loyalist':
      return topTools.length === 0
        ? activeDays
        : { figure: [{ value: percent(topTools[0].share) }], label: `on ${topTools[0].name}` }
    case 'token-burner':
      return tokens === null
        ? activeDays
        : { figure: [{ value: compactTokens(tokens.total) }], label: 'tokens' }
    case 'explorer':
    case 'newcomer':
      return activeDays
    default: {
      const exhaustive: never = id
      return exhaustive
    }
  }
}
