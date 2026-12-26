// The tools /welcome offers. The page draws its choices from this list and the
// onboarding API validates against it, so the two can't drift apart.
//
// Ids are stored in users.metadata.top_tools: rename a label freely, but never
// an id.

const CHAT = [
  { id: 'chatgpt', label: 'ChatGPT' },
  { id: 'claude', label: 'Claude' },
  { id: 'gemini', label: 'Gemini' },
  { id: 'grok', label: 'Grok' },
  { id: 'perplexity', label: 'Perplexity' },
  { id: 'deepseek', label: 'DeepSeek' }
] as const

// Most used first: a phone shows only the start of this list until asked.
const CODING_AGENTS = [
  { id: 'cursor', label: 'Cursor' },
  { id: 'claude-code', label: 'Claude Code' },
  { id: 'codex', label: 'Codex' },
  { id: 'copilot', label: 'Copilot' },
  { id: 'windsurf', label: 'Windsurf' },
  { id: 'opencode', label: 'OpenCode' },
  { id: 't3-code', label: 'T3 Code' },
  { id: 'hermes', label: 'Hermes' },
  { id: 'amp', label: 'Amp' },
  { id: 'cline', label: 'Cline' },
  { id: 'roo-code', label: 'Roo Code' },
  { id: 'devin', label: 'Devin' },
  { id: 'droid', label: 'Droid' },
  { id: 'kiro', label: 'Kiro' },
  { id: 'zed', label: 'Zed' },
  { id: 'aider', label: 'Aider' },
  { id: 'gemini-cli', label: 'Gemini CLI' },
  { id: 'goose', label: 'Goose' },
  { id: 'kilo-code', label: 'Kilo Code' },
  { id: 'pi', label: 'Pi' }
] as const

const APP_BUILDERS = [
  { id: 'v0', label: 'v0' },
  { id: 'lovable', label: 'Lovable' },
  { id: 'bolt', label: 'Bolt' },
  { id: 'replit', label: 'Replit' }
] as const

const EVERYTHING_ELSE = [
  { id: 'midjourney', label: 'Midjourney' },
  { id: 'other', label: 'Other' }
] as const

export type OnboardingToolId =
  | (typeof CHAT)[number]['id']
  | (typeof CODING_AGENTS)[number]['id']
  | (typeof APP_BUILDERS)[number]['id']
  | (typeof EVERYTHING_ELSE)[number]['id']

export interface OnboardingToolGroup {
  label: string
  tools: readonly { id: OnboardingToolId; label: string }[]
}

export const ONBOARDING_TOOL_GROUPS: readonly OnboardingToolGroup[] = [
  { label: 'Chat', tools: CHAT },
  { label: 'Coding agents', tools: CODING_AGENTS },
  { label: 'App builders', tools: APP_BUILDERS },
  { label: 'Everything else', tools: EVERYTHING_ELSE }
]

export const MAX_ONBOARDING_TOOLS = 4

const TOOL_IDS: ReadonlySet<string> = new Set(
  ONBOARDING_TOOL_GROUPS.flatMap((group) => group.tools.map((tool) => tool.id))
)

export function isOnboardingToolId(value: unknown): value is OnboardingToolId {
  return typeof value === 'string' && TOOL_IDS.has(value)
}

/** The picks worth storing from an untrusted body: known, once each, in the
 *  order they were picked, and no more than the page allows. */
export function parseOnboardingTools(value: unknown): OnboardingToolId[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.filter(isOnboardingToolId))].slice(0, MAX_ONBOARDING_TOOLS)
}
