import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WrapDay } from '@/lib/wrapped/types'
import { devFixture, parseFixtureId, WRAP_FIXTURE_IDS } from '@/lib/wrapped/fixture'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('fixtures', () => {
  it('exist only in development', () => {
    for (const env of ['production', 'test'] as const) {
      vi.stubEnv('NODE_ENV', env)
      for (const id of WRAP_FIXTURE_IDS) expect(devFixture(id)).toBeNull()
    }
  })

  it('accepts only the known names', () => {
    expect(WRAP_FIXTURE_IDS.map(parseFixtureId)).toEqual([...WRAP_FIXTURE_IDS])
    expect(parseFixtureId('constructor')).toBeNull()
    expect(parseFixtureId(null)).toBeNull()
  })

  it.each(WRAP_FIXTURE_IDS)('%s adds up', (id) => {
    vi.stubEnv('NODE_ENV', 'development')
    const wrap = devFixture(id)
    expect(wrap).not.toBeNull()
    if (!wrap) return
    const { daily } = wrap
    const sum = (pick: (day: WrapDay) => number) =>
      daily.reduce((total, day) => total + pick(day), 0)
    expect(sum((day) => day.activeMs)).toBe(wrap.totals.activeMs)
    expect(sum((day) => day.tokens)).toBe(wrap.tokens?.total ?? 0)
    expect(daily.filter((day) => day.activeMs > 0 || day.tokens > 0)).toHaveLength(
      wrap.totals.activeDays
    )
    expect(wrap.empty).toBe(wrap.totals.activeDays === 0)
  })
})
