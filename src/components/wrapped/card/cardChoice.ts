'use client'

// The last theme and size someone picked, kept for next time.

import { useCallback, useState } from 'react'
import { CARD_SIZE_IDS, type CardSizeId } from './cardLayout'
import { CARD_THEME_IDS, type CardThemeId } from './cardThemes'

export const CARD_THEME_KEY = 'cribble.wrapped.theme'
export const CARD_SIZE_KEY = 'cribble.wrapped.size'

function read<Id extends string>(key: string, ids: Id[], fallback: Id): Id {
  try {
    const stored = window.localStorage.getItem(key)
    return ids.find((id) => id === stored) ?? fallback
  } catch {
    return fallback
  }
}

function useStored<Id extends string>(key: string, ids: Id[], fallback: Id) {
  const [value, setValue] = useState(() => read(key, ids, fallback))
  const choose = useCallback(
    (next: Id) => {
      setValue(next)
      try {
        window.localStorage.setItem(key, next)
      } catch {
        // Private mode: it still holds for this visit.
      }
    },
    [key]
  )
  return [value, choose] as const
}

export const useCardTheme = () => useStored<CardThemeId>(CARD_THEME_KEY, CARD_THEME_IDS, 'cobalt')
export const useCardSize = () => useStored<CardSizeId>(CARD_SIZE_KEY, CARD_SIZE_IDS, 'post')
