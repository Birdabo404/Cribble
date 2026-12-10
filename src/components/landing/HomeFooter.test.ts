import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const source = readFileSync(
  path.resolve(process.cwd(), 'src/components/landing/HomeFooter.tsx'),
  'utf8'
)

const codeOnly = source
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')

describe('HomeFooter guardrails', () => {
  it('renders copyright, at most two quiet links, and omits fake status text', () => {
    expect(codeOnly).toContain('&copy; 2026 Cribble')
    expect(codeOnly).toContain('href="/leaderboard"')
    expect(codeOnly).toContain('href="https://github.com/Birdabo404/Cribble"')
    const linkMatches = codeOnly.match(/<(?:Link|a)\b/g) ?? []
    expect(linkMatches.length).toBeLessThanOrEqual(2)
    expect(codeOnly).not.toMatch(/all systems nominal/i)
    expect(codeOnly).not.toMatch(/supabase|\/api\/status/i)
  })

  it('uses aria-hidden, display font, clamp()/vw sizing, overflow hidden, and background-clip:text', () => {
    expect(codeOnly).toContain('aria-hidden="true"')
    expect(codeOnly).toContain('CRIBBLE.')
    expect(codeOnly).toContain('font-display')
    expect(codeOnly).toMatch(/font-size:\s*clamp\([^;]*vw[^;]*\)/)
    expect(codeOnly).toContain('overflow: hidden;')
    expect(codeOnly).toContain('background-clip: text;')
    expect(codeOnly).toContain('-webkit-background-clip: text;')
    expect(codeOnly).toMatch(/linear-gradient\(\s*to bottom,\s*transparent 0%/)
    expect(codeOnly).not.toContain('var(--lx-sheet)')
  })

  it('respects #107 Firefox performance constraints (no blur, backdrop-filter, shadows, or animations)', () => {
    expect(codeOnly).not.toMatch(/backdrop-filter|blur\(/i)
    expect(codeOnly).not.toMatch(/box-shadow|text-shadow|drop-shadow/i)
    expect(codeOnly).not.toMatch(/@keyframes|\banimation\s*:|ScrollTrigger/i)
  })
})
