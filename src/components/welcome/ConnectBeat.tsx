'use client'

// What stands under the BrowserLink picture while the extension is being
// added (INSTALL) and while this device registers (LINK).
import { Button, ButtonLink, StatusLine } from '@/components/ui/controls'
import { BeatFoot } from '@/components/welcome/BeatFoot'
import {
  storeCta,
  storeNote,
  type ExtensionStore
} from '@/components/welcome/extensionStores'
import type { ChromiumForkName } from '@/lib/extensionInstall'

export function InstallFoot({
  store,
  forkName,
  opened,
  reconnecting,
  showHelp,
  onOpenStore,
  onReconnect
}: {
  store: ExtensionStore
  forkName: ChromiumForkName | null
  /** The store has been opened from here at least once. */
  opened: boolean
  reconnecting: boolean
  /** The page has already reloaded itself once and still found nothing. */
  showHelp: boolean
  onOpenStore: () => void
  onReconnect: () => void
}) {
  return (
    <BeatFoot
      status={
        reconnecting ? (
          <StatusLine
            kind="waiting"
            title="Connecting to the extension"
            note="This page reloads once to reach it."
          />
        ) : showHelp ? (
          <StatusLine
            kind="problem"
            title="The extension hasn’t answered yet"
            note={
              <>
                Check that it is switched on, then{' '}
                <button type="button" onClick={onReconnect} className="ui-link">
                  connect again
                </button>
                .
              </>
            }
          />
        ) : opened ? (
          <StatusLine
            kind="waiting"
            title="Waiting for the install"
            note={
              <>
                {forkName === 'Edge'
                  ? 'Edge asks once to allow this store. Choose Allow, then come back.'
                  : 'This page connects when you come back.'}{' '}
                Already added?{' '}
                <button type="button" onClick={onReconnect} className="ui-link">
                  Connect now
                </button>
              </>
            }
          />
        ) : (
          <StatusLine kind="plain" title={store.storeName} note={storeNote(store, forkName)} />
        )
      }
    >
      <ButtonLink variant="primary" href={store.url} onClick={onOpenStore}>
        {storeCta(store, forkName)}
      </ButtonLink>
    </BeatFoot>
  )
}

export type LinkView = 'linking' | 'linked' | 'failed' | 'unverified'

export function LinkFoot({
  view,
  leaving,
  canLeave,
  onRetry,
  onLeave
}: {
  view: LinkView
  /** A returning player is being sent back to where they were. */
  leaving: boolean
  /** The link keeps failing: offer the dashboard, which registers the
   *  device itself. */
  canLeave: boolean
  onRetry: () => void
  onLeave: () => void
}) {
  switch (view) {
    case 'linking':
      return (
        <BeatFoot
          status={<StatusLine kind="waiting" title="Linking" note="This takes about a second." />}
        />
      )
    case 'linked':
      return (
        <BeatFoot
          status={
            <StatusLine
              kind="done"
              title="Linked"
              note={
                leaving ? 'Taking you back now.' : 'Your time in AI tools counts from here.'
              }
            />
          }
        />
      )
    case 'failed':
      return (
        <BeatFoot
          status={
            <StatusLine
              kind="problem"
              title="The link didn’t go through"
              note="Nothing was lost. Try it again."
            />
          }
        >
          {canLeave && <Button onClick={onLeave}>Go to dashboard</Button>}
          <Button variant="primary" onClick={onRetry}>
            Retry the link
          </Button>
        </BeatFoot>
      )
    case 'unverified':
      return (
        <BeatFoot
          status={
            <StatusLine
              kind="problem"
              title="Your account didn’t load"
              note="This page can’t confirm the link. Your dashboard finishes it when you arrive."
            />
          }
        >
          <Button variant="primary" onClick={onLeave}>
            Go to dashboard
          </Button>
        </BeatFoot>
      )
    default: {
      const exhaustive: never = view
      return exhaustive
    }
  }
}
