'use client'

// The questions /welcome asks before any setup. Each one is a title, one
// kind of choice and the same foot; the page owns the answers.
import { useId, useState, type ReactNode } from 'react'
import { BrandIcon } from '@/components/brand/BrandIcon'
import type { BrandId } from '@/components/brand/brandMarks'
import { ROLE_ICONS } from '@/components/roleIcons'
import { Button } from '@/components/ui/controls'
import {
  IconAsterisk,
  IconBookOpen,
  IconCheck,
  IconGrid,
  IconMicroscope,
  IconOrbit,
  IconSolo,
  IconSparkles,
  IconTeam,
  IconWrench,
  IconX,
  IconZap
} from '@/components/welcome/icons'
import {
  ChoiceCard,
  ChoiceChip,
  StageActions,
  StageShell,
  type IconComponent
} from '@/components/welcome/shared'
import type { CountMode } from '@/lib/countMode'
import {
  MAX_ONBOARDING_TOOLS,
  ONBOARDING_TOOL_GROUPS,
  type OnboardingToolGroup,
  type OnboardingToolId
} from '@/lib/onboardingTools'
import { TEAM_TERMS, type BillingTerm } from '@/lib/planTerms'
import { ROLE_OPTIONS } from '@/lib/roles'

const GOALS: { id: string; label: string; hint: string; icon: IconComponent }[] = [
  { id: 'learn', label: 'Learn a skill', hint: 'Study and practice', icon: IconBookOpen },
  { id: 'build', label: 'Build a product', hint: 'Ship something real', icon: IconWrench },
  { id: 'research', label: 'Do research', hint: 'Academic or industry', icon: IconMicroscope },
  { id: 'work', label: 'Work faster', hint: 'More done per day', icon: IconZap },
  { id: 'hobby', label: 'Stay curious', hint: 'Looking around', icon: IconOrbit },
  { id: 'other', label: 'Something else', hint: 'Tell us later', icon: IconAsterisk }
]

// Exhaustive on purpose: a tool added to the list without a mark won't compile.
const TOOL_MARKS: Record<OnboardingToolId, BrandId | null> = {
  chatgpt: 'chatgpt',
  claude: 'claude',
  gemini: 'gemini',
  grok: 'grok',
  perplexity: 'perplexity',
  deepseek: 'deepseek',
  cursor: 'cursor',
  'claude-code': 'claude-code',
  codex: 'codex',
  copilot: 'copilot',
  windsurf: 'windsurf',
  opencode: 'opencode',
  't3-code': 't3-code',
  hermes: 'hermes',
  amp: 'amp',
  cline: 'cline',
  'roo-code': 'roo-code',
  devin: 'devin',
  droid: 'droid',
  kiro: 'kiro',
  zed: 'zed',
  aider: 'aider',
  'gemini-cli': 'gemini-cli',
  goose: 'goose',
  'kilo-code': 'kilo-code',
  pi: 'pi',
  v0: 'v0',
  lovable: 'lovable',
  bolt: 'bolt',
  replit: 'replit',
  midjourney: 'midjourney',
  other: null
}

export function ModeStage({
  value,
  onChange,
  onNext
}: {
  value: string | null
  onChange: (v: string) => void
  onNext: () => void
}) {
  return (
    <StageShell
      title="Who is this account for?"
      subtitle="Play for yourself, or put your company on the board."
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <ChoiceCard
          selected={value === 'solo'}
          onClick={() => onChange('solo')}
          icon={<IconSolo size={20} />}
          title="Solo"
          body="Count your own usage, keep a streak and climb the leaderboard."
        />
        <ChoiceCard
          selected={value === 'team'}
          onClick={() => onChange('team')}
          icon={<IconTeam size={20} />}
          title="Team"
          body="A company profile with a gold badge and up to 10 teammates."
        />
      </div>

      <StageActions>
        <Button variant="primary" onClick={onNext} disabled={!value}>
          Continue
        </Button>
      </StageActions>
    </StageShell>
  )
}

const TEAM_TERM_ORDER: { id: BillingTerm; label: string; aside?: string }[] = [
  { id: 'yearly', label: 'Yearly', aside: '2 months free' },
  { id: 'monthly', label: 'Monthly' }
]

export function TeamStage({
  term,
  onTermChange,
  saving,
  onCheckout,
  onContinueSolo,
  onBack
}: {
  term: BillingTerm
  onTermChange: (t: BillingTerm) => void
  saving: boolean
  onCheckout: () => void
  onContinueSolo: () => void
  onBack: () => void
}) {
  return (
    <StageShell
      title="Put your company on the board."
      subtitle="This account becomes the team. Teammates wear its mark and keep their own profiles."
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {TEAM_TERM_ORDER.map((option) => (
          <ChoiceCard
            key={option.id}
            selected={term === option.id}
            onClick={() => onTermChange(option.id)}
            title={option.label}
            body={TEAM_TERMS[option.id].announce}
            aside={option.aside && <span className="ui-small">{option.aside}</span>}
          />
        ))}
      </div>

      <ul className="card-enter mt-6 space-y-2.5">
        <ListItem>A gold team badge next to your name</ListItem>
        <ListItem>A square avatar for your logo</ListItem>
        <ListItem>Up to 10 teammates on the leaderboard with your mark</ListItem>
      </ul>
      <p className="card-enter ui-small mt-6 max-w-[600px]">
        After payment we check by hand that the company is yours. The badge unlocks within 24
        hours.
      </p>

      <StageActions
        onBack={onBack}
        note={
          <button type="button" onClick={onContinueSolo} className="ui-link ml-1">
            Continue solo
          </button>
        }
      >
        <Button variant="primary" onClick={onCheckout} disabled={saving}>
          {saving ? 'Opening checkout…' : 'Go to checkout'}
        </Button>
      </StageActions>
    </StageShell>
  )
}

function privacyContent(countMode: CountMode | null): {
  subtitle: string
  counted: string[]
  never: string[]
} {
  const mode = countMode ?? 'browser'
  switch (mode) {
    case 'browser':
      return {
        subtitle:
          'The extension measures which AI tools you visit and for how long. Not what you type, and not what comes back.',
        counted: [
          'The AI sites you visit, like chatgpt.com',
          'Active and idle minutes per tab',
          'How often you open each tool',
          'When it last synced, for your streak'
        ],
        never: [
          'Your prompts',
          'The model’s answers',
          'Your chat history or files',
          'Keystrokes, clipboard or screen'
        ]
      }
    case 'tokens':
      return {
        subtitle:
          'The CLI reads your coding agents’ local usage stats and syncs daily totals. Not your code, and not your prompts.',
        counted: [
          'Daily token totals per agent and model',
          'What those tokens would cost',
          'The name you give each machine',
          'When it last synced'
        ],
        never: [
          'Your code or diffs',
          'Prompts or model answers',
          'File paths or repo names',
          'Anything else on your machine'
        ]
      }
    case 'both':
      return {
        subtitle:
          'The extension measures time in AI tools. The CLI syncs daily token totals. Neither reads what you type or what comes back.',
        counted: [
          'The AI sites you visit and active minutes',
          'Daily token totals per agent and model',
          'What those tokens would cost',
          'When it last synced, for your streak'
        ],
        never: [
          'Your prompts or code',
          'The model’s answers',
          'Your chat history or files',
          'Keystrokes, clipboard or screen'
        ]
      }
    default: {
      const exhaustive: never = mode
      return exhaustive
    }
  }
}

export function PrivacyStage({
  countMode,
  onNext,
  onBack
}: {
  countMode: CountMode | null
  onNext: () => void
  onBack: () => void
}) {
  const copy = privacyContent(countMode)
  return (
    <StageShell title="What Cribble can and can’t see." subtitle={copy.subtitle}>
      <div className="card-enter ui-card grid sm:grid-cols-2">
        <div className="p-5 sm:p-6">
          <h2 className="ui-heading">What we count</h2>
          <ul className="mt-4 space-y-2.5">
            {copy.counted.map((text) => (
              <ListItem key={text}>{text}</ListItem>
            ))}
          </ul>
        </div>
        <div className="border-t border-ui-line p-5 sm:border-l sm:border-t-0 sm:p-6">
          <h2 className="ui-heading">What we never see</h2>
          <ul className="mt-4 space-y-2.5">
            {copy.never.map((text) => (
              <ListItem key={text} cross>
                {text}
              </ListItem>
            ))}
          </ul>
        </div>
      </div>

      <StageActions onBack={onBack}>
        <Button variant="primary" onClick={onNext}>
          Continue
        </Button>
      </StageActions>
    </StageShell>
  )
}

function ListItem({ cross, children }: { cross?: boolean; children: ReactNode }) {
  const Mark = cross ? IconX : IconCheck
  return (
    <li className="flex gap-3 text-[14px] leading-[22px] text-ui-ink">
      <Mark size={15} className={`mt-[3.5px] shrink-0 ${cross ? 'text-ui-ink-3' : 'text-ui-ink'}`} />
      <span>{children}</span>
    </li>
  )
}

export function RoleStage({
  value,
  onChange,
  onNext,
  onBack
}: {
  value: string | null
  onChange: (v: string) => void
  onNext: () => void
  onBack: () => void
}) {
  return (
    <StageShell
      title="What do you do?"
      subtitle="It shows on your profile and in recaps. You can change it later."
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {ROLE_OPTIONS.map((role) => {
          const Icon = ROLE_ICONS[role.id] ?? IconSparkles
          return (
            <ChoiceCard
              key={role.id}
              selected={value === role.id}
              onClick={() => onChange(role.id)}
              icon={<Icon size={20} />}
              title={role.label}
              body={<span className="hidden first-letter:uppercase sm:block">{role.hint}</span>}
            />
          )
        })}
      </div>

      <StageActions onBack={onBack}>
        <Button variant="primary" onClick={onNext} disabled={!value}>
          Continue
        </Button>
      </StageActions>
    </StageShell>
  )
}

export function GoalStage({
  value,
  onChange,
  onNext,
  onBack
}: {
  value: string | null
  onChange: (v: string) => void
  onNext: () => void
  onBack: () => void
}) {
  return (
    <StageShell title="What do you use AI for?" subtitle="Pick the main reason.">
      <div className="grid gap-3 sm:grid-cols-2">
        {GOALS.map((goal) => (
          <ChoiceCard
            key={goal.id}
            selected={value === goal.id}
            onClick={() => onChange(goal.id)}
            icon={<goal.icon size={20} />}
            title={goal.label}
            body={<span className="hidden sm:block">{goal.hint}</span>}
          />
        ))}
      </div>

      <StageActions onBack={onBack}>
        <Button variant="primary" onClick={onNext} disabled={!value}>
          Continue
        </Button>
      </StageActions>
    </StageShell>
  )
}

export function ToolsStage({
  value,
  onChange,
  onSubmit,
  onBack,
  saving,
  finalStep
}: {
  value: string[]
  onChange: (v: string[]) => void
  onSubmit: () => void
  onBack: () => void
  saving: boolean
  /** Nothing follows on this path, so the button may promise the dashboard. */
  finalStep: boolean
}) {
  const full = value.length >= MAX_ONBOARDING_TOOLS
  const toggle = (id: string) => {
    if (value.includes(id)) onChange(value.filter((x) => x !== id))
    else if (!full) onChange([...value, id])
  }

  return (
    <StageShell
      title="Which tools do you open most?"
      subtitle={`Pick up to ${MAX_ONBOARDING_TOOLS}. Cribble finds the rest once tracking is on.`}
    >
      <div className="space-y-6 sm:space-y-5">
        {ONBOARDING_TOOL_GROUPS.map((group) => (
          <ToolGroup key={group.label} group={group} value={value} full={full} onToggle={toggle} />
        ))}
      </div>

      <StageActions onBack={onBack} note={`${value.length} of ${MAX_ONBOARDING_TOOLS} picked`}>
        <Button variant="primary" onClick={onSubmit} disabled={saving}>
          {finalStep ? (saving ? 'Opening dashboard…' : 'Open dashboard') : saving ? 'Saving…' : 'Continue'}
        </Button>
      </StageActions>
    </StageShell>
  )
}

/** Phones show this many of a long group before "Show more". */
const PHONE_LIMIT = 10

function ToolGroup({
  group,
  value,
  full,
  onToggle
}: {
  group: OnboardingToolGroup
  value: string[]
  full: boolean
  onToggle: (id: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const gridId = useId()
  // A pick never folds away, so what's behind the button depends on the picks.
  const foldable = group.tools.slice(PHONE_LIMIT).filter((tool) => !value.includes(tool.id))

  return (
    <div
      role="group"
      aria-label={group.label}
      className="card-enter lg:grid lg:grid-cols-[120px_minmax(0,1fr)] lg:gap-4"
    >
      <h2 className="mb-2.5 text-[14px] leading-5 text-ui-ink-2 lg:mb-0 lg:pt-3" aria-hidden>
        {group.label}
      </h2>
      <div>
        <div id={gridId} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {group.tools.map((tool) => {
            const selected = value.includes(tool.id)
            const mark = TOOL_MARKS[tool.id]
            const folds = !expanded && foldable.includes(tool)
            return (
              <ChoiceChip
                key={tool.id}
                selected={selected}
                disabled={!selected && full}
                onClick={() => onToggle(tool.id)}
                className={folds ? 'max-sm:hidden' : ''}
              >
                {mark ? <BrandIcon id={mark} size={18} /> : <IconGrid size={18} />}
                <span className="truncate">{tool.label}</span>
              </ChoiceChip>
            )
          })}
        </div>
        {foldable.length > 0 && (
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={gridId}
            onClick={() => setExpanded((open) => !open)}
            className="ui-link mt-4 sm:hidden"
          >
            {expanded ? 'Show fewer' : `Show ${foldable.length} more`}
          </button>
        )}
      </div>
    </div>
  )
}
