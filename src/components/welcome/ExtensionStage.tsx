'use client'

// The browser lane's setup stage: INSTALL → LINK → PIN → FIRST SIGNAL →
// RANK, one card with only the current beat in it. The beat is derived
// (extensionPhase.ts) from what the extension reports through the handshake
// and what the server has stored — never from the user claiming a step. PIN
// is the one acknowledged beat, because nothing can see a toolbar.
//
// This file owns the sequence. The work lives in hooks (useExtensionLink,
// useStoreReturn, useFirstSignal, useBeatSwap) and each beat draws itself.
import { useEffect, useRef, useState } from 'react'
import type { ExtensionIdentity } from '@/lib/extensionBridge'
import type { ChromiumForkName, ExtensionBrowserFamily } from '@/lib/extensionInstall'
import { Button, StatusLine } from '@/components/ui/controls'
import { BeatFoot } from '@/components/welcome/BeatFoot'
import {
  BrowserLink,
  LINK_ROUND_TRIP_MS,
  type BrowserLinkState
} from '@/components/welcome/BrowserLink'
import { InstallFoot, LinkFoot, type LinkView } from '@/components/welcome/ConnectBeat'
import {
  EXTENSION_PHASES,
  deriveExtensionPhase,
  phaseIndex,
  type ExtensionPhase
} from '@/components/welcome/extensionPhase'
import { EXTENSION_STORES, runningBrowser } from '@/components/welcome/extensionStores'
import { RankReveal } from '@/components/welcome/RankReveal'
import { StageShell } from '@/components/welcome/shared'
import { SignalBeat } from '@/components/welcome/SignalBeat'
import type { VerifiedSignal } from '@/components/welcome/signalState'
import { pinRecipe } from '@/components/welcome/toolbarSim'
import { ToolbarSim } from '@/components/welcome/ToolbarSim'
import { useBeatSwap } from '@/components/welcome/useBeatSwap'
import { useExtensionLink } from '@/components/welcome/useExtensionLink'
import { useFirstSignal } from '@/components/welcome/useFirstSignal'
import { useStoreReturn } from '@/components/welcome/useStoreReturn'
import { welcomeMotionReduced } from '@/components/welcome/welcomeMotion'
import type { ExtensionProgressSnapshot } from '@/components/welcome/welcomeProgress'

/** Dwell on the solid line before the next beat. */
const LINKED_DWELL_MS = 650

/** Dwell on LINKED before a returning player is sent on. */
const FORWARD_MS = 900

/** ?dev=1 only: something to draw when the jumper forces the reveal. */
const DEV_SIGNAL: VerifiedSignal = {
  points: 40,
  standing: { rank: 149, totalPlayers: 150 }
}

export interface ExtensionStageProps {
  /** Numeric owner id from the onboarding GET — what /api/extension/sync
   *  binds the device to. Null until the status lands, and null for good
   *  if the GET failed. */
  userId: number | null
  /** True once the onboarding GET settled, whatever it returned. With
   *  userId still null after that, this page can't verify the link. */
  statusKnown: boolean
  /** The latest handshake answer, from the page's detection hook. */
  identity: ExtensionIdentity | null
  detected: boolean
  /** True once the first handshake attempt settled, whatever it found. */
  checked: boolean
  /** One more handshake on demand. A null answer un-detects and hands the
   *  search back to the poll loop. */
  refresh: () => Promise<ExtensionIdentity | null>
  browserFamily: ExtensionBrowserFamily | null
  /** The running Chromium fork, for copy and the practice toolbar. */
  forkName: ChromiumForkName | null
  /** Already on the board and onboarded before: here only because the
   *  extension went missing, so they reconnect and are sent on. */
  returningPlayer: boolean
  /** False on the 'both' lane, where the agent-link stage still follows. */
  finalStep: boolean
  /** The loadout — orders the FIRST SIGNAL tools. */
  topTools: string[]
  progress: ExtensionProgressSnapshot
  /** Partial update; the page merges and persists it. */
  onProgress: (patch: Partial<ExtensionProgressSnapshot>) => void
  /** On to whatever follows this stage. */
  onDone: () => void
  onLeaderboard: () => void
  /** Persists progress with fastResume + autoReconnects bumped, then
   *  reloads. Session resume lands right back here with no intro. */
  onReconnect: () => void
  /** Dev only: forces a beat. Null lets the machine run. */
  devPhaseOverride?: ExtensionPhase | null
  /** The beat on screen, for the page's step cue. */
  onPhase: (phase: ExtensionPhase) => void
}

export function ExtensionStage({
  userId,
  statusKnown,
  identity,
  detected,
  checked,
  refresh,
  browserFamily,
  forkName,
  returningPlayer,
  finalStep,
  topTools,
  progress,
  onProgress,
  onDone,
  onLeaderboard,
  onReconnect,
  devPhaseOverride = null,
  onPhase
}: ExtensionStageProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const live = devPhaseOverride === null

  const { linked, failed, failures, retry } = useExtensionLink({
    enabled: live,
    detected,
    identity,
    userId,
    refresh
  })
  const { reconnecting, reconnect } = useStoreReturn({
    enabled: live,
    detected,
    progress,
    onReconnect
  })

  // Someone who acknowledged the pin in this sitting is mid-mission, however
  // the page was reloaded; they get their reveal instead of being sent on.
  const forwarding = returningPlayer && !progress.pinAcknowledged && live
  const { caught, verified } = useFirstSignal({
    active: live && linked && !forwarding,
    queued: identity?.queueSize ?? 0
  })

  const [revealed, setRevealed] = useState(false)
  const derived = deriveExtensionPhase({
    detected,
    identity,
    userId,
    pinAcknowledged: progress.pinAcknowledged,
    signalVerified: verified !== null,
    revealed
  })
  const rawPhase = devPhaseOverride ?? derived
  useEffect(() => {
    if (live && derived === 'reveal') setRevealed(true)
  }, [live, derived])

  const linkHold = useLinkHold(rawPhase)
  const phase: ExtensionPhase =
    linkHold !== 'released' && phaseIndex(rawPhase) > phaseIndex('link')
      ? 'link'
      : forwarding && linked
      ? 'link'
      : rawPhase

  // The onboarding GET settled without an id (5xx, network): nothing on this
  // page can bind or verify the device. The app gate only needs the
  // extension to answer, and the dashboard registers it on arrival.
  const linkUnverified = statusKnown && userId === null
  const linkView: LinkView =
    linked && linkHold !== 'linking'
      ? 'linked'
      : failed
      ? 'failed'
      : linkUnverified
      ? 'unverified'
      : 'linking'

  const forwardNow = forwarding && linkView === 'linked'
  useEffect(() => {
    if (!forwardNow) return
    const id = window.setTimeout(onDone, FORWARD_MS)
    return () => window.clearTimeout(id)
  }, [forwardNow, onDone])

  const shownPhase = useBeatSwap(rootRef, phase, samePicture)
  useEffect(() => onPhase(shownPhase), [onPhase, shownPhase])

  const [practised, setPractised] = useState(false)
  const recipe = pinRecipe(browserFamily, forkName)
  const browser = runningBrowser(browserFamily, forkName)
  const store = EXTENSION_STORES.find((s) => s.family === browserFamily) ?? EXTENSION_STORES[0]
  const reveal = verified ?? (live ? null : DEV_SIGNAL)
  const copy = beatCopy(shownPhase, {
    returningPlayer,
    linkView,
    browserName: browser.name,
    clicks: recipe.steps.length
  })
  const connecting = shownPhase === 'install' || shownPhase === 'link'
  const linkState: BrowserLinkState = shownPhase === 'install' ? 'idle' : linkView

  return (
    <div ref={rootRef}>
      <StageShell
        title={<span className="beat-swap block">{copy.title}</span>}
        subtitle={<span className="beat-swap block">{copy.subtitle}</span>}
      >
        <div className="card-enter ui-card overflow-hidden">
          {connecting ? (
            <>
              <div className="beat-picture h-[200px] sm:h-[248px]">
                <BrowserLink browser={browser.brand} state={linkState} />
              </div>
              <div className="border-t border-ui-line">
                <div className="beat-swap">
                  {shownPhase === 'install' && store && (
                    <InstallFoot
                      store={store}
                      forkName={forkName}
                      opened={progress.storeOpenedAt !== null}
                      reconnecting={reconnecting || (!checked && progress.autoReconnects > 0)}
                      showHelp={checked && progress.autoReconnects > 0}
                      onOpenStore={() => onProgress({ storeOpenedAt: Date.now() })}
                      onReconnect={reconnect}
                    />
                  )}
                  {shownPhase === 'link' && (
                    <LinkFoot
                      view={linkView}
                      leaving={forwarding}
                      canLeave={failures > 1}
                      onRetry={retry}
                      onLeave={onDone}
                    />
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="beat-swap">
              {shownPhase === 'pin' && (
                <>
                  <ToolbarSim recipe={recipe} onPinned={() => setPractised(true)} />
                  <div className="border-t border-ui-line">
                    <BeatFoot status={<PinStatus practised={practised} forkName={forkName} />}>
                      <Button
                        variant="primary"
                        onClick={() => onProgress({ pinAcknowledged: true })}
                      >
                        Continue
                      </Button>
                    </BeatFoot>
                  </div>
                </>
              )}
              {shownPhase === 'signal' && <SignalBeat topTools={topTools} caught={caught} />}
              {shownPhase === 'reveal' && reveal && (
                <RankReveal
                  signal={reveal}
                  domain={caught?.domain ?? null}
                  primary={
                    finalStep
                      ? { label: 'See the leaderboard', onClick: onLeaderboard }
                      : { label: 'Set up token tracking', onClick: onDone }
                  }
                  secondary={
                    finalStep
                      ? { label: 'Go to dashboard', onClick: onDone }
                      : { label: 'See the leaderboard', onClick: onLeaderboard }
                  }
                />
              )}
            </div>
          )}
        </div>

        {shownPhase === 'signal' && (
          <p className="beat-swap ui-small mt-5">
            <button type="button" onClick={onDone} className="ui-link font-medium">
              {finalStep ? 'Explore dashboard first' : 'Set up tokens first'}
            </button>
            <span className="mt-1 block sm:ml-3 sm:mt-0 sm:inline">
              You’ll stay unranked until your first prompt.
            </span>
          </p>
        )}
        <span className="sr-only" aria-live="polite">
          {`Step ${phaseIndex(shownPhase) + 1} of ${EXTENSION_PHASES.length}: ${copy.title}`}
        </span>
      </StageShell>
    </div>
  )
}

function beatCopy(
  phase: ExtensionPhase,
  context: {
    returningPlayer: boolean
    linkView: LinkView
    browserName: string
    clicks: number
  }
): { title: string; subtitle: string } {
  const { browserName } = context
  switch (phase) {
    case 'install':
      return context.returningPlayer
        ? {
            title: `Cribble isn’t running in ${browserName}.`,
            subtitle: 'Your account is fine. Add the extension here, or switch it back on.'
          }
        : {
            title: `Add Cribble to ${browserName}.`,
            subtitle: 'It counts which AI tools you open and for how long. Not what you type.'
          }
    case 'link':
      return linkCopy(context.linkView, browserName)
    case 'pin':
      return {
        title: 'Pin Cribble to your toolbar.',
        subtitle: `${context.clicks === 2 ? 'Two' : 'Three'} clicks keep your score in sight. Try them on this one first.`
      }
    case 'signal':
      return {
        title: 'Send your first prompt.',
        subtitle: 'Ask any AI tool something. It puts you on the leaderboard.'
      }
    case 'reveal':
      return {
        title: 'You’re on the leaderboard.',
        subtitle: 'Counted from your first signal, a moment ago.'
      }
    default: {
      const exhaustive: never = phase
      return exhaustive
    }
  }
}

function linkCopy(view: LinkView, browserName: string): { title: string; subtitle: string } {
  switch (view) {
    case 'linking':
      return {
        title: `Linking ${browserName} to your account.`,
        subtitle: 'So what it counts goes to you.'
      }
    case 'linked':
      return {
        title: `${browserName} is linked.`,
        subtitle: 'What it counts goes to your account.'
      }
    case 'failed':
    case 'unverified':
      return {
        title: `${browserName} isn’t linked yet.`,
        subtitle: 'The extension is in. It still needs your account.'
      }
    default: {
      const exhaustive: never = view
      return exhaustive
    }
  }
}

function PinStatus({
  practised,
  forkName
}: {
  practised: boolean
  forkName: ChromiumForkName | null
}) {
  if (forkName === 'Arc') {
    return (
      <StatusLine
        kind="plain"
        title="Arc hides its toolbar"
        note="Yours may sit somewhere else. Tracking works without the pin."
      />
    )
  }
  return practised ? (
    <StatusLine
      kind="done"
      title="Now the real one"
      note="Same clicks, at the top right of this window."
    />
  ) : (
    <StatusLine kind="plain" title="Optional" note="Tracking works without the pin." />
  )
}

/** The LINK beat's picture outlasts its work: 'linking' until the dot has
 *  been there and back, 'linked' while the solid line is read, then
 *  'released'. A mount that was linked from its first handshake never
 *  showed LINK and holds nothing; neither does reduced motion. */
function useLinkHold(rawPhase: ExtensionPhase): 'linking' | 'linked' | 'released' {
  const [hold, setHold] = useState<'linking' | 'linked' | 'released'>('released')
  const linkingSinceRef = useRef<number | null>(null)

  useEffect(() => {
    if (rawPhase === 'install') {
      linkingSinceRef.current = null
      setHold('released')
      return
    }
    if (rawPhase === 'link') {
      linkingSinceRef.current ??= Date.now()
      setHold('linking')
      return
    }
    if (linkingSinceRef.current === null || welcomeMotionReduced()) {
      setHold('released')
      return
    }
    const runLeft = Math.max(0, linkingSinceRef.current + LINK_ROUND_TRIP_MS - Date.now())
    const timers = [
      window.setTimeout(() => setHold('linked'), runLeft),
      window.setTimeout(() => setHold('released'), runLeft + LINKED_DWELL_MS)
    ]
    linkingSinceRef.current = null
    return () => timers.forEach((id) => window.clearTimeout(id))
  }, [rawPhase])

  return hold
}

/** INSTALL and LINK are the same picture, so it stays put between them. */
function samePicture(from: ExtensionPhase, to: ExtensionPhase): boolean {
  return phaseIndex(from) <= phaseIndex('link') && phaseIndex(to) <= phaseIndex('link')
}
