import { describe, expect, it } from 'vitest'
import { SOURCES } from './burnSource'

describe('burnSource SOURCES', () => {
  it('labels the cursor source as GROK BUILD while keeping the internal id', () => {
    expect(SOURCES).toEqual([
      { id: 'cli', label: 'CLI' },
      { id: 'cursor', label: 'GROK BUILD' }
    ])
  })
})
