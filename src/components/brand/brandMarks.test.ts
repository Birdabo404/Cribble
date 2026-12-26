import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BRAND_MARKS } from './brandMarks'

describe('BRAND_MARKS', () => {
  for (const [id, mark] of Object.entries(BRAND_MARKS)) {
    it(`${id} has something to draw`, () => {
      if (mark.kind === 'ink') {
        expect(mark.path.length).toBeGreaterThan(0)
      } else {
        expect(existsSync(join(process.cwd(), 'public', mark.src))).toBe(true)
      }
    })
  }
})
