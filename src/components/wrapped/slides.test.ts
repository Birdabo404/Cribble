import { describe, expect, it } from 'vitest'
import type { WrapData } from '@/lib/wrapped/types'
import { unfurlFacts } from './unfurlFacts'
import { buildSlides, describeSlide, isTokenOnly } from './slides'
import { sampleWrap, tokenOnlyWrap } from './testWraps'

const without = (patch: Partial<WrapData>) => buildSlides(sampleWrap(patch))

describe('buildSlides', () => {
  it('runs the whole story when everything is there', () => {
    expect(buildSlides(sampleWrap())).toEqual([
      'time',
      'tools',
      'days',
      'tokens',
      'rank',
      'persona',
      'share'
    ])
  })

  it.each([
    ['tokens', without({ tokens: null })],
    ['rank', without({ rank: null })],
    ['tools', without({ topTools: [] })],
    ['persona', without({ persona: null })],
    ['days', without({ busiestDay: null, longestStreak: null })],
    ['days', without({ daily: [] })]
  ] as const)('skips %s when its data is missing', (slide, slides) => {
    expect(slides).not.toContain(slide)
    expect(slides).toHaveLength(6)
    expect(slides.at(-1)).toBe('share')
  })

  it('skips a token total of zero', () => {
    const tokens = { total: 0, costUsd: null, topModel: null, topAgent: null }
    expect(without({ tokens })).not.toContain('tokens')
  })

  it('has no story for an empty wrap', () => {
    expect(without({ empty: true })).toEqual([])
  })
})

describe('a CLI-only wrap', () => {
  const wrap = tokenOnlyWrap()

  it('is recognised, and drops the tools slide', () => {
    expect(isTokenOnly(wrap)).toBe(true)
    expect(buildSlides(wrap)).toEqual(['time', 'days', 'tokens', 'persona', 'share'])
  })

  it('leads with active days and tokens, never with zero hours', () => {
    const spoken = describeSlide('time', wrap)
    expect(spoken).toBe('79 active days since Sep 2, 2026. 1.09B tokens burned.')
    expect(spoken).not.toMatch(/\b0 ?(h|m|hours)\b/)
    expect(unfurlFacts(wrap)).toMatchObject({ figure: '1.09B', figureLabel: 'tokens' })
  })

  it('says nothing about a cost it does not know', () => {
    expect(describeSlide('tokens', wrap)).toBe('1.09B tokens burned.')
  })
})

describe('describeSlide', () => {
  it('has something plain to say for every slide', () => {
    const wrap = sampleWrap()
    for (const id of buildSlides(wrap)) {
      const spoken = describeSlide(id, wrap)
      expect(spoken.length).toBeGreaterThan(10)
      expect(spoken).not.toMatch(/undefined|null|NaN|\u2014/)
    }
  })

  it('calls the rank current', () => {
    expect(describeSlide('rank', sampleWrap())).toMatch(/^Current rank/)
  })
})

describe('unfurlFacts', () => {
  it('shows at most three facts and never repeats the centerpiece', () => {
    expect(unfurlFacts(sampleWrap()).rows.map((row) => row.label)).toEqual([
      'tokens',
      'current rank',
      'longest streak'
    ])
    expect(unfurlFacts(tokenOnlyWrap()).rows.map((row) => row.label)).toEqual([
      'longest streak',
      'active days'
    ])
  })
})
