// The one place /welcome says where you are. A named list beside the work on
// a wide screen, a single line above it on a narrow one.
import { IconCheck } from '@/components/welcome/icons'

export interface CueStep {
  id: string
  label: string
}

export function StepCue({
  steps,
  current,
  finished = false
}: {
  steps: readonly CueStep[]
  /** Index of the step on screen. */
  current: number
  /** The step on screen is an outcome, not work: show it as done. */
  finished?: boolean
}) {
  return (
    <nav aria-label="Setup progress">
      <p className="ui-small mb-4 lg:hidden">
        <span className="font-semibold text-ui-ink">{steps[current]?.label}</span>
        <span className="ml-2 tabular-nums">
          {current + 1} of {steps.length}
        </span>
      </p>
      <ol className="hidden space-y-1 lg:block">
        {steps.map((step, i) => {
          const done = i < current || (finished && i === current)
          const here = i === current
          return (
            <li
              key={step.id}
              aria-current={here ? 'step' : undefined}
              className={`flex h-8 items-center gap-2.5 text-[14px] leading-5 ${
                here ? 'font-semibold text-ui-ink' : done ? 'text-ui-ink-2' : 'text-ui-ink-3'
              }`}
            >
              <span className="flex w-4 shrink-0 justify-center">
                {done ? (
                  <IconCheck size={14} className="ui-pop" />
                ) : (
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${here ? 'bg-ui-accent' : 'bg-ui-line-strong'}`}
                  />
                )}
              </span>
              {step.label}
              {done && <span className="sr-only"> (done)</span>}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
