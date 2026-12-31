'use client'

import type { ReactNode } from 'react'

export interface CardOption<Id extends string> {
  id: Id
  name: string
  mark: ReactNode
}

/** A segmented control. Native radios underneath, so arrow keys and screen
 *  readers work without any help. */
export function CardPicker<Id extends string>({
  legend,
  name,
  options,
  value,
  locked,
  onChange
}: {
  legend: string
  name: string
  options: Array<CardOption<Id>>
  value: Id
  /** While a picture is being taken, so it is the one that was asked for. */
  locked: boolean
  onChange: (id: Id) => void
}) {
  return (
    <fieldset disabled={locked} className="min-w-0">
      <legend className="sr-only">{legend}</legend>
      <div className="grid grid-cols-4 rounded-[10px] border border-ui-line">
        {options.map((option) => (
          <label
            key={option.id}
            className="ui-press relative flex h-11 cursor-pointer items-center justify-center gap-2 rounded-[9px] text-[13px] font-semibold leading-5 text-ui-ink-2 has-[:checked]:bg-ui-raised has-[:checked]:text-ui-ink has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ui-accent"
          >
            <input
              type="radio"
              name={name}
              value={option.id}
              checked={option.id === value}
              onChange={() => onChange(option.id)}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
            {option.mark}
            {option.name}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
