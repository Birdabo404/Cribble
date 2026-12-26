import { describe, expect, it } from 'vitest'
import { qrMatrix } from './qrMatrix'

describe('qrMatrix', () => {
  const { size, path } = qrMatrix('https://cribble.dev/login?invite=CRIB-AB2C-DE3F')
  const modules = [...path.matchAll(/M(\d+) (\d+)h1v1h-1z/g)].map(([, x, y]) => [
    Number(x),
    Number(y)
  ])

  it('leaves the four-module quiet zone scanners need on every side', () => {
    const all = modules.flat()
    expect(Math.min(...all)).toBe(4)
    expect(Math.max(...all)).toBe(size - 5)
  })

  it('draws the finder pattern corners', () => {
    const dark = new Set(modules.map(([x, y]) => `${x},${y}`))
    const last = size - 5
    expect(dark.has('4,4')).toBe(true)
    expect(dark.has(`${last},4`)).toBe(true)
    expect(dark.has(`4,${last}`)).toBe(true)
  })
})
