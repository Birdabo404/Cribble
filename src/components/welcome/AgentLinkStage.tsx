'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import {
  AGENT_CLI_COMMANDS,
  AGENT_PLATFORMS,
  DEFAULT_AGENT_PLATFORM,
  agentPlatform,
  detectAgentPlatform,
  type AgentPlatformId
} from '@/lib/agentCli'
import {
  formatCompactTokenCount,
  tokenAgentLabel,
  usdDisplayParts
} from '@/lib/tokenLeaderboard'
import type { TokenUsageResponse } from '@/lib/userTokenUsage'
import { Button, IconButton, StatusLine } from '@/components/ui/controls'
import { BeatFoot } from '@/components/welcome/BeatFoot'
import { IconCheck, IconCopy } from '@/components/welcome/icons'
import { ChoiceCard, ChoiceChip, StageActions, StageShell } from '@/components/welcome/shared'
import type { CueStep } from '@/components/welcome/StepCue'
import { useBeatSwap } from '@/components/welcome/useBeatSwap'
import { welcomeMotionReduced } from '@/components/welcome/welcomeMotion'
import type { AgentProgressSnapshot } from '@/components/welcome/welcomeProgress'

const SYNC_POLL_MS = 4_000
const COPIED_MS = 1_800

export type AgentPhase = 'install' | 'key' | 'connect' | 'sync'
type AgentBeat = AgentPhase | 'synced'

export const AGENT_PHASES: readonly (CueStep & { id: AgentPhase })[] = [
  { id: 'install', label: 'Install the CLI' },
  { id: 'key', label: 'Create a key' },
  { id: 'connect', label: 'Connect' },
  { id: 'sync', label: 'First sync' }
]

interface MintedKey {
  key: string
  prefix: string
  label: string
}

interface SyncPreview {
  totalTokens: string
  storedCostUsd: string
  topAgent: string | null
}

type ConsentState =
  | { phase: 'idle' }
  | { phase: 'saving'; join: boolean }
  | { phase: 'done'; joined: boolean }

function responseError(data: unknown, fallback: string): string {
  if (
    typeof data === 'object' &&
    data !== null &&
    'error' in data &&
    typeof data.error === 'string'
  ) {
    return data.error
  }
  return fallback
}

function parseMintedKey(data: unknown): MintedKey | null {
  if (
    typeof data !== 'object' ||
    data === null ||
    !('key' in data) ||
    typeof data.key !== 'string' ||
    !('prefix' in data) ||
    typeof data.prefix !== 'string' ||
    !('label' in data) ||
    typeof data.label !== 'string'
  ) {
    return null
  }
  return { key: data.key, prefix: data.prefix, label: data.label }
}

// availableBounds !== null means at least one sync was EVER ingested —
// that's the "first sync received" signal, regardless of the default
// range's totals. A malformed response reads as not-synced: keep polling.
function readSyncPreview(data: unknown): SyncPreview | null {
  if (typeof data !== 'object' || data === null) return null
  const response = data as Partial<TokenUsageResponse>
  if (response.success !== true) return null
  if (response.availableBounds === null || response.availableBounds === undefined) {
    return null
  }
  return {
    totalTokens: response.totals?.totalTokens ?? '0',
    storedCostUsd: response.totals?.storedCostUsd ?? '0',
    topAgent: response.breakdowns?.agents.items[0]?.name ?? null
  }
}

/**
 * The token lane's setup stage: install the CLI, create this machine's key,
 * connect, sync. One card with only the current step in it, like the browser
 * lane's. The last step is heard, not claimed: the page polls until the
 * account's first token sync is stored, then asks whether to publish it.
 */
export function AgentLinkStage({
  initialProgress,
  onProgress,
  onPhase,
  onFinish
}: {
  /** Phase booleans restored by session resume. The minted key itself is
   *  never persisted (shown once by design), so a resumed KEY step mints
   *  again or takes the "I already have a key" path. */
  initialProgress: AgentProgressSnapshot
  /** Mirrors phase-boolean changes up to the page, which persists them. */
  onProgress: (next: AgentProgressSnapshot) => void
  /** The step on screen, for the page's step cue; null once synced. */
  onPhase: (phase: AgentPhase | null) => void
  /** Terminal navigation — the page owns the router. */
  onFinish: (path: string) => void
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const tokensRef = useRef<HTMLSpanElement>(null)
  const usdRef = useRef<HTMLSpanElement>(null)

  const [installDone, setInstallDone] = useState(initialProgress.installDone)
  const [connectDone, setConnectDone] = useState(initialProgress.connectDone)
  const [platform, setPlatform] = useState<AgentPlatformId>(DEFAULT_AGENT_PLATFORM)
  const [machineLabel, setMachineLabel] = useState('')
  const [minting, setMinting] = useState(false)
  const [mintedKey, setMintedKey] = useState<MintedKey | null>(null)
  const [keySkipped, setKeySkipped] = useState(initialProgress.keySkipped)
  const [mintError, setMintError] = useState<string | null>(null)
  const [preview, setPreview] = useState<SyncPreview | null>(null)
  const [consent, setConsent] = useState<ConsentState>({ phase: 'idle' })
  const [consentError, setConsentError] = useState<string | null>(null)

  // Report the phase booleans upward whenever they move, so a reload can
  // restore them. Fires once on mount too — an idempotent echo.
  useEffect(() => {
    onProgress({ installDone, connectDone, keySkipped })
  }, [installDone, connectDone, keySkipped, onProgress])

  // Open on the command this visitor can actually run. Deliberately an
  // effect: the server has no navigator, so detecting during render would
  // hydrate a different choice than it painted. A manual pick outlives it —
  // this only ever fires on mount.
  useEffect(() => {
    setPlatform(detectAgentPlatform())
  }, [])

  const synced = preview !== null
  const phaseDone: Record<AgentPhase, boolean> = {
    install: installDone || synced,
    key: mintedKey !== null || keySkipped || synced,
    connect: connectDone || synced,
    sync: synced
  }
  const beat: AgentBeat = AGENT_PHASES.find((p) => !phaseDone[p.id])?.id ?? 'synced'
  const shown = useBeatSwap(rootRef, beat)
  useEffect(() => onPhase(shown === 'synced' ? null : shown), [onPhase, shown])

  // Listen for the first sync. Starts immediately (an account that synced
  // before skips straight to the ask) and stops once detected or unmounted.
  useEffect(() => {
    if (synced) return
    let cancelled = false
    const poll = async () => {
      try {
        const res = await fetch('/api/user/token-usage', {
          credentials: 'include',
          cache: 'no-store'
        })
        if (!res.ok || cancelled) return
        const data: unknown = await res.json().catch(() => null)
        if (cancelled) return
        const next = readSyncPreview(data)
        if (next) setPreview(next)
      } catch {
        // Network hiccup — the next tick retries.
      }
    }
    void poll()
    const id = window.setInterval(() => void poll(), SYNC_POLL_MS)
    return () => {
      cancelled = true
      window.clearInterval(id)
    }
  }, [synced])

  const mintKey = useCallback(async () => {
    const label = machineLabel.trim()
    if (minting || !label) return
    setMinting(true)
    setMintError(null)
    try {
      const res = await fetch('/api/user/agent-keys', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label })
      })
      const data: unknown = await res.json().catch(() => null)
      const created = parseMintedKey(data)
      if (!res.ok || created === null) {
        throw new Error(responseError(data, 'Could not create an agent key'))
      }
      setMintedKey(created)
    } catch (error) {
      setMintError(
        error instanceof Error ? error.message : 'Could not create an agent key'
      )
    } finally {
      setMinting(false)
    }
  }, [machineLabel, minting])

  const chooseSharing = useCallback(
    async (join: boolean) => {
      if (consent.phase === 'saving') return
      setConsent({ phase: 'saving', join })
      setConsentError(null)
      try {
        const res = await fetch('/api/user/agent-sharing', {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: join })
        })
        const data: unknown = await res.json().catch(() => null)
        if (!res.ok) {
          throw new Error(
            responseError(data, 'Could not update Burn Board sharing')
          )
        }
        setConsent({ phase: 'done', joined: join })
      } catch (error) {
        setConsentError(
          error instanceof Error
            ? error.message
            : 'Could not update Burn Board sharing'
        )
        setConsent({ phase: 'idle' })
      }
    },
    [consent.phase]
  )

  // The totals count up. React already renders the exact final numbers, so
  // reduced motion has nothing to do.
  useGSAP(
    () => {
      if (!preview || shown !== 'synced' || welcomeMotionReduced()) return
      const tokensEl = tokensRef.current
      const usdEl = usdRef.current
      const tokensTarget = Number(preview.totalTokens)
      const usdTarget = Number(preview.storedCostUsd)
      if (!tokensEl || !usdEl || !Number.isFinite(tokensTarget) || !Number.isFinite(usdTarget)) {
        return
      }
      const finalTokens = formatCompactTokenCount(preview.totalTokens)
      const finalUsd = usdDisplayParts(preview.storedCostUsd).number
      const counter = { tokens: 0, usd: 0 }
      gsap.to(counter, {
        tokens: tokensTarget,
        usd: usdTarget,
        duration: 1.1,
        ease: 'power2.out',
        snap: { tokens: 1 },
        onUpdate: () => {
          tokensEl.textContent = formatCompactTokenCount(String(Math.round(counter.tokens)))
          usdEl.textContent = usdDisplayParts(counter.usd.toFixed(2)).number
        },
        // Land exactly on the strings React rendered, so a later re-render
        // can't shift the digits.
        onComplete: () => {
          tokensEl.textContent = finalTokens
          usdEl.textContent = finalUsd
        }
      })
    },
    { scope: rootRef, dependencies: [preview, shown] }
  )

  const installTarget = agentPlatform(platform)
  const topAgentName = preview ? tokenAgentLabel(preview.topAgent) : null
  const maxKeysHit = mintError?.includes('Maximum of 5') === true
  const copy = BEAT_COPY[shown]
  const chosen =
    consent.phase === 'idle' ? null : consent.phase === 'saving' ? consent.join : consent.joined

  return (
    <div ref={rootRef}>
      <StageShell
        title={<span className="beat-swap block">{copy.title}</span>}
        subtitle={<span className="beat-swap block">{copy.subtitle}</span>}
      >
        <div className="card-enter ui-card overflow-hidden">
          <div className="beat-swap">
            {shown === 'install' && (
              <>
                <BeatBody>
                  <div role="group" aria-label="Your operating system" className="flex flex-wrap gap-2.5">
                    {AGENT_PLATFORMS.map((option) => (
                      <ChoiceChip
                        key={option.id}
                        selected={option.id === platform}
                        onClick={() => setPlatform(option.id)}
                      >
                        <span>{option.label}</span>
                      </ChoiceChip>
                    ))}
                  </div>
                  <CopyField key={installTarget.install} label="Install command" text={installTarget.install} />
                </BeatBody>
                <Foot
                  status={
                    <StatusLine
                      kind="plain"
                      title="Run it in your terminal"
                      note={
                        installTarget.beta
                          ? `Needs Node 18 or newer. ${installTarget.label} tracking is in beta.`
                          : 'Needs Node 18 or newer.'
                      }
                    />
                  }
                >
                  <Button variant="primary" onClick={() => setInstallDone(true)}>
                    Continue
                  </Button>
                </Foot>
              </>
            )}

            {shown === 'key' && (
              <>
                <BeatBody>
                  <label className="block">
                    <span className="ui-heading block">Computer name</span>
                    <input
                      value={machineLabel}
                      onChange={(event) => setMachineLabel(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') void mintKey()
                      }}
                      placeholder="Personal MacBook"
                      autoComplete="off"
                      maxLength={40}
                      disabled={minting}
                      className="ui-field mt-2 w-full px-3.5 text-[15px] placeholder:text-ui-ink-3 sm:max-w-[360px]"
                    />
                  </label>
                  {mintError && (
                    <p role="alert" className="ui-small text-ui-accent-text">
                      {mintError}
                      {maxKeysHit && ' Revoke one in Settings, under Token tracker CLI.'}
                    </p>
                  )}
                  <p>
                    <button
                      type="button"
                      onClick={() => setKeySkipped(true)}
                      className="ui-link text-[14px] leading-5"
                    >
                      Use a key I already have
                    </button>
                  </p>
                </BeatBody>
                <Foot
                  status={
                    <StatusLine
                      kind="plain"
                      title="You see the key once"
                      note="It comes up on the next step, ready to paste."
                    />
                  }
                >
                  <Button onClick={() => setInstallDone(false)}>Back</Button>
                  <Button
                    variant="primary"
                    onClick={() => void mintKey()}
                    disabled={minting || !machineLabel.trim()}
                  >
                    {minting ? 'Creating key…' : 'Create key'}
                  </Button>
                </Foot>
              </>
            )}

            {shown === 'connect' && (
              <>
                <BeatBody>
                  <CopyField label="Run this" text={AGENT_CLI_COMMANDS.connect} />
                  {mintedKey && <CopyField label="Then paste this key" text={mintedKey.key} />}
                </BeatBody>
                <Foot
                  status={
                    mintedKey ? (
                      <StatusLine
                        kind="plain"
                        title={`Key for ${mintedKey.label}`}
                        note="Copy it now. It isn’t shown again."
                      />
                    ) : (
                      <StatusLine
                        kind="plain"
                        title="Paste your key when it asks"
                        note="Your keys are in Settings, under Token tracker CLI."
                      />
                    )
                  }
                >
                  {!mintedKey && <Button onClick={() => setKeySkipped(false)}>Back</Button>}
                  <Button variant="primary" onClick={() => setConnectDone(true)}>
                    Continue
                  </Button>
                </Foot>
              </>
            )}

            {shown === 'sync' && (
              <>
                <BeatBody>
                  <CopyField label="Run this" text={AGENT_CLI_COMMANDS.sync} />
                  <p className="ui-small">
                    To keep it syncing in the background, run{' '}
                    <code className="font-data text-ui-ink">{AGENT_CLI_COMMANDS.autoSync}</code>.
                  </p>
                </BeatBody>
                <Foot
                  status={
                    <StatusLine
                      kind="live"
                      title="Listening for your first sync"
                      note="This page moves on when it lands."
                    />
                  }
                >
                  <Button onClick={() => setConnectDone(false)}>Back</Button>
                </Foot>
              </>
            )}

            {shown === 'synced' && preview && (
              <div className="p-5 sm:p-6">
                <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span
                    ref={tokensRef}
                    className="text-[56px] font-semibold tabular-nums leading-none tracking-[-0.04em] sm:text-[72px]"
                  >
                    {formatCompactTokenCount(preview.totalTokens)}
                  </span>
                  <span className="ui-body">tokens</span>
                </p>
                <p className="ui-body mt-3 tabular-nums">
                  About $<span ref={usdRef}>{usdDisplayParts(preview.storedCostUsd).number}</span>
                  {topAgentName && `, mostly ${topAgentName}`}
                </p>
              </div>
            )}
          </div>
        </div>

        {shown === 'synced' ? (
          <div className="beat-swap">
            <h2 className="ui-heading mt-8">Show these totals on the Burn Board?</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <ChoiceCard
                selected={chosen === true}
                disabled={consent.phase === 'saving'}
                onClick={() => void chooseSharing(true)}
                title="Join the Burn Board"
                body="Shows your username, token totals, estimated cost and the agents and models behind them."
              />
              <ChoiceCard
                selected={chosen === false}
                disabled={consent.phase === 'saving'}
                onClick={() => void chooseSharing(false)}
                title="Keep them private"
                body="Only you see them. You can join later in Settings."
              />
            </div>
            {consentError && (
              <p role="alert" className="ui-small mt-3 text-ui-accent-text">
                {consentError}
              </p>
            )}
            <StageActions>
              {consent.phase !== 'done' ? (
                <Button onClick={() => onFinish('/dashboard/tokens')}>Decide later</Button>
              ) : consent.joined ? (
                <>
                  <Button onClick={() => onFinish('/dashboard/tokens')}>Open token dashboard</Button>
                  <Button
                    variant="primary"
                    onClick={() => onFinish('/leaderboard?view=tokens&welcome=1')}
                  >
                    See the Burn Board
                  </Button>
                </>
              ) : (
                <>
                  <Button onClick={() => onFinish('/leaderboard?view=tokens')}>
                    See the Burn Board
                  </Button>
                  <Button variant="primary" onClick={() => onFinish('/dashboard/tokens')}>
                    Open token dashboard
                  </Button>
                </>
              )}
            </StageActions>
          </div>
        ) : (
          <p className="mt-5">
            <button
              type="button"
              onClick={() => onFinish('/dashboard/tokens')}
              className="ui-link text-[13px] font-medium leading-5"
            >
              Do this later
            </button>
          </p>
        )}
      </StageShell>
    </div>
  )
}

const BEAT_COPY: Record<AgentBeat, { title: string; subtitle: string }> = {
  install: {
    title: 'Install the Cribble CLI.',
    subtitle: 'It reads your coding agents’ local usage stats. Not your code, and not your prompts.'
  },
  key: {
    title: 'Create a key for this computer.',
    subtitle: 'Give it a name you’ll recognize, so you can revoke it later.'
  },
  connect: {
    title: 'Connect the CLI to your account.',
    subtitle: 'It asks for your key once and remembers it.'
  },
  sync: {
    title: 'Send your first token count.',
    subtitle: 'One command uploads your daily totals.'
  },
  synced: {
    title: 'Your tokens are in.',
    subtitle: 'The last 30 days on this account.'
  }
}

function BeatBody({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col justify-center gap-5 p-5 sm:min-h-[248px] sm:p-6">{children}</div>
  )
}

function Foot({ status, children }: { status: ReactNode; children: ReactNode }) {
  return (
    <div className="border-t border-ui-line">
      <BeatFoot status={status}>{children}</BeatFoot>
    </div>
  )
}

/** Text meant for a terminal, with the button that puts it on the clipboard. */
function CopyField({ label, text }: { label: string; text: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const copy = async () => {
    window.clearTimeout(timer.current)
    try {
      await navigator.clipboard.writeText(text)
      setState('copied')
      timer.current = window.setTimeout(() => setState('idle'), COPIED_MS)
    } catch {
      setState('failed')
    }
  }

  return (
    <div>
      <p className="ui-heading">{label}</p>
      <div className="ui-field mt-2 flex items-center gap-2 pl-3.5">
        <code className="min-w-0 flex-1 select-all break-all py-2 font-data text-[14px] leading-6">
          {text}
        </code>
        <IconButton label={`Copy ${label.toLowerCase()}`} onClick={() => void copy()}>
          {state === 'copied' ? (
            <IconCheck size={18} className="ui-pop text-ui-ok" />
          ) : (
            <IconCopy size={18} />
          )}
        </IconButton>
      </div>
      <p role="status" className={state === 'failed' ? 'ui-small mt-2' : 'sr-only'}>
        {state === 'copied' && 'Copied'}
        {state === 'failed' && 'Copying is blocked here. Select the text instead.'}
      </p>
    </div>
  )
}
