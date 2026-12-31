'use client'

import { useEffect, useState } from 'react'
import { loadWrap, type WrapLoad, type WrapSource } from './loadWrap'
import {
  EmptyScreen,
  ErrorScreen,
  LoadingScreen,
  NotFoundScreen,
  SignedOutScreen
} from './StatusScreens'
import { Story } from './Story'

type View = WrapLoad | { status: 'loading' }

export function WrapExperience({
  username,
  origin
}: {
  /** Null on your own page. */
  username: string | null
  origin: string
}) {
  const [view, setView] = useState<View>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const source: WrapSource = username === null ? { kind: 'own' } : { kind: 'public', username }
    setView({ status: 'loading' })
    loadWrap(source, window.location.search, controller.signal).then(setView, () => {
      // Only an abort rejects: the page moved on.
    })
    return () => controller.abort()
  }, [username, attempt])

  switch (view.status) {
    case 'loading':
      return <LoadingScreen />
    case 'signed-out':
      return <SignedOutScreen />
    case 'not-found':
      return <NotFoundScreen />
    case 'error':
      return <ErrorScreen onRetry={() => setAttempt((n) => n + 1)} />
    case 'ready':
      return view.data.empty ? (
        <EmptyScreen username={username === null ? null : view.data.user.username} />
      ) : (
        <Story data={view.data} isOwn={username === null} origin={origin} />
      )
    default: {
      const exhaustive: never = view
      return exhaustive
    }
  }
}
