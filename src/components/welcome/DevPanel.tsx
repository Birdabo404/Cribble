'use client'

// Jumps to any stage and beat. Mounted behind an inline NODE_ENV check in
// the page, so production builds drop it.
import { EXTENSION_PHASES, type ExtensionPhase } from '@/components/welcome/extensionPhase'
import type { Stage } from '@/components/welcome/shared'

const SELECT_CLASS = 'h-7 rounded border border-ui-line bg-ui-surface px-1.5 text-[12px] text-ui-ink-2'

export function DevPanel({
  stages,
  stage,
  onStage,
  phase,
  onPhase
}: {
  stages: Stage[]
  stage: Stage
  onStage: (stage: Stage) => void
  /** Null lets the extension stage run on real signals. */
  phase: ExtensionPhase | null
  onPhase: (phase: ExtensionPhase | null) => void
}) {
  return (
    <div className="fixed bottom-2 left-2 z-50 flex gap-1.5 opacity-30 transition-opacity focus-within:opacity-100 hover:opacity-100">
      <select
        aria-label="Dev: stage"
        className={SELECT_CLASS}
        value={stage}
        onChange={(event) => {
          const next = stages.find((s) => s === event.target.value)
          if (next) onStage(next)
        }}
      >
        {stages.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>
      <select
        aria-label="Dev: beat"
        className={SELECT_CLASS}
        value={phase ?? ''}
        onChange={(event) =>
          onPhase(EXTENSION_PHASES.find((p) => p.id === event.target.value)?.id ?? null)
        }
      >
        <option value="">live beat</option>
        {EXTENSION_PHASES.map((p) => (
          <option key={p.id} value={p.id}>
            {p.id}
          </option>
        ))}
      </select>
    </div>
  )
}
