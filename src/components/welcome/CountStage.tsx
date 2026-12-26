'use client'

import { BrandIcon } from '@/components/brand/BrandIcon'
import type { BrandId } from '@/components/brand/brandMarks'
import { Button } from '@/components/ui/controls'
import { ChoiceCard, StageActions, StageShell } from '@/components/welcome/shared'
import type { CountMode } from '@/lib/countMode'

const COUNT_OPTIONS: { id: CountMode; label: string; hint: string; brands: BrandId[] }[] = [
  {
    id: 'browser',
    label: 'Time in the browser',
    hint: 'An extension counts active minutes in ChatGPT, Claude and other AI sites.',
    brands: ['chatgpt', 'claude', 'gemini', 'perplexity']
  },
  {
    id: 'tokens',
    label: 'Coding agent tokens',
    hint: 'A small CLI counts what Claude Code, Codex and Cursor use.',
    brands: ['claude-code', 'codex', 'cursor']
  },
  {
    id: 'both',
    label: 'Both',
    hint: 'Browser time and tokens on one profile. Setup takes one more step.',
    brands: ['chatgpt', 'gemini', 'claude-code', 'cursor']
  }
]

export function CountStage({
  value,
  onChange,
  onNext,
  onBack
}: {
  value: CountMode | null
  onChange: (v: CountMode) => void
  onNext: () => void
  onBack: () => void
}) {
  return (
    <StageShell
      title="What should Cribble count?"
      subtitle="You can add the other one later in Settings."
    >
      <div className="space-y-3">
        {COUNT_OPTIONS.map((option) => (
          <ChoiceCard
            key={option.id}
            selected={value === option.id}
            onClick={() => onChange(option.id)}
            title={option.label}
            body={option.hint}
            aside={
              <span className="mr-2 hidden items-center gap-3 self-center sm:flex">
                {option.brands.map((brand) => (
                  <BrandIcon key={brand} id={brand} size={20} />
                ))}
              </span>
            }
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
