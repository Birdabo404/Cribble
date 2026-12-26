import { describe, expect, it } from 'vitest'
import {
  isOnboardingToolId,
  MAX_ONBOARDING_TOOLS,
  ONBOARDING_TOOL_GROUPS,
  parseOnboardingTools
} from './onboardingTools'

const allTools = ONBOARDING_TOOL_GROUPS.flatMap((group) => [...group.tools])
const codingAgents =
  ONBOARDING_TOOL_GROUPS.find((group) => group.label === 'Coding agents')?.tools ?? []

describe('ONBOARDING_TOOL_GROUPS', () => {
  it('lists every tool once', () => {
    expect(new Set(allTools.map((tool) => tool.id)).size).toBe(allTools.length)
    expect(new Set(allTools.map((tool) => tool.label)).size).toBe(allTools.length)
  })

  it('keeps the ids people have already saved', () => {
    const saved = [
      'chatgpt', 'claude', 'gemini', 'grok', 'perplexity', 'deepseek', 'cursor',
      'claude-code', 'codex', 'copilot', 'windsurf', 'v0', 'lovable', 'bolt',
      'replit', 'midjourney', 'other'
    ]
    expect(saved.filter((id) => !isOnboardingToolId(id))).toEqual([])
  })

  it('offers the coding agents people asked for', () => {
    expect(codingAgents.map((tool) => tool.label)).toEqual(
      expect.arrayContaining([
        'T3 Code', 'Hermes', 'Cursor', 'Claude Code', 'Codex', 'Windsurf', 'OpenCode', 'Amp',
        'Cline', 'Roo Code', 'Aider', 'Devin', 'Copilot', 'Kiro', 'Droid', 'Zed'
      ])
    )
  })

  it('fills whole rows of the four-column grid with coding agents', () => {
    expect(codingAgents.length % 4).toBe(0)
  })
})

describe('parseOnboardingTools', () => {
  it('accepts every tool the page offers', () => {
    for (const tool of allTools) expect(parseOnboardingTools([tool.id])).toEqual([tool.id])
  })

  it('drops unknown, repeated and non-string picks and keeps the order', () => {
    expect(
      parseOnboardingTools(['t3-code', 'nope', 7, null, 'hermes', 't3-code', 'constructor'])
    ).toEqual(['t3-code', 'hermes'])
  })

  it('stops at the number the page allows', () => {
    const picks = codingAgents.map((tool) => tool.id)
    expect(parseOnboardingTools(picks)).toEqual(picks.slice(0, MAX_ONBOARDING_TOOLS))
  })

  it('reads anything but a list as no picks', () => {
    for (const value of [undefined, null, 'cursor', { 0: 'cursor' }]) {
      expect(parseOnboardingTools(value)).toEqual([])
    }
  })
})
