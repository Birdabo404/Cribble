import { describe, expect, it } from 'vitest'
import type { WrapPersonaId } from '@/lib/wrapped/types'
import { PERSONA_COPY } from './persona'
import { wrapFilename, wrapShareText, wrapUrl } from './shareText'
import { sampleWrap, tokenOnlyWrap } from './testWraps'

const origin = 'https://cribble.dev'

describe('wrapShareText', () => {
  it('leads with the persona and ends with the public link', () => {
    expect(wrapShareText(sampleWrap(), { isOwn: true, origin })).toBe(
      [
        'My 2026 on Cribble: The Furnace',
        '',
        '412h with AI tools since Jul 15',
        '1.24B tokens burned',
        '#42 right now (top 4%)',
        '',
        'https://cribble.dev/wrapped/2026/birdabo'
      ].join('\n')
    )
  })

  it('credits the owner when someone else shares it', () => {
    expect(wrapShareText(sampleWrap(), { isOwn: false, origin })).toMatch(
      /^@birdabo's 2026 on Cribble/
    )
  })

  it('leaves out what is not there', () => {
    const text = wrapShareText({ ...tokenOnlyWrap(), persona: null }, { isOwn: true, origin })
    expect(text).toContain('79 active days since Sep 2')
    expect(text).not.toMatch(/#|null|undefined|\b0h\b/)
  })

  it('has no em dash and fits a post for every persona', () => {
    for (const persona of Object.keys(PERSONA_COPY) as WrapPersonaId[]) {
      for (const isOwn of [true, false]) {
        const text = wrapShareText(sampleWrap({ persona }), { isOwn, origin })
        expect(text).not.toMatch(/\u2014|full year/i)
        expect(text.length).toBeLessThanOrEqual(280)
      }
    }
  })
})

describe('links and filenames', () => {
  it('escapes the handle in the link and strips it for the file', () => {
    expect(wrapUrl('https://cribble.dev/', 'a b')).toBe('https://cribble.dev/wrapped/2026/a%20b')
    expect(wrapFilename('../a b', 'post')).toBe('cribble-2026-..ab-post.png')
    expect(wrapFilename('日本', 'x')).toBe('cribble-2026-wrap-x.png')
  })
})
