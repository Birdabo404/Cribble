'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { ThemeToggle } from '@/components/ThemeToggle'
import { LiquidMark } from '@/components/brand/LiquidMark'
import type { CountMode } from '@/lib/countMode'
import { parseCountMode } from '@/lib/countMode'
import {
  currentChromiumForkName,
  currentExtensionBrowserFamily,
  evaluateExtensionGate,
  isExtensionCapableBrowser,
  isExtensionInstallEnabled,
  type ChromiumForkName,
  type ExtensionBrowserFamily
} from '@/lib/extensionInstall'
import { dismissMobileNotice } from '@/lib/mobileExtensionNotice'
import { isPhoneOrTablet } from '@/lib/mobileUserAgent'
import type { BillingTerm } from '@/lib/planTerms'
import { useExtensionDetection } from '@/hooks/useExtensionDetection'
import { StatusLine } from '@/components/ui/controls'
import { AGENT_PHASES, AgentLinkStage, type AgentPhase } from '@/components/welcome/AgentLinkStage'
import { CountStage } from '@/components/welcome/CountStage'
import { DevPanel } from '@/components/welcome/DevPanel'
import { ExtensionStage } from '@/components/welcome/ExtensionStage'
import {
  EXTENSION_PHASES,
  phaseIndex,
  type ExtensionPhase
} from '@/components/welcome/extensionPhase'
import {
  GoalStage,
  ModeStage,
  PrivacyStage,
  RoleStage,
  TeamStage,
  ToolsStage
} from '@/components/welcome/QuestionStages'
import { STAGE_LABELS, type Stage } from '@/components/welcome/shared'
import { parseSignalVerified } from '@/components/welcome/signalState'
import { StepCue, type CueStep } from '@/components/welcome/StepCue'
import { WelcomeHandoff } from '@/components/welcome/WelcomeHandoff'
import {
  CRIBBLE_EASE,
  welcomeMotionReduced
} from '@/components/welcome/welcomeMotion'
import {
  EMPTY_AGENT_PROGRESS,
  EMPTY_EXTENSION_PROGRESS,
  clearWelcomeProgress,
  isProgressFresh,
  loadWelcomeProgress,
  readTokenSetupRequest,
  saveWelcomeProgress,
  type AgentProgressSnapshot,
  type ExtensionProgressSnapshot,
  type WelcomeProgress
} from '@/components/welcome/welcomeProgress'
import {
  WELCOME_AMBIENCE_VOLUME,
  createWelcomeVoiceSession,
  isWelcomeAudioMuteKey,
  readWelcomeAudioMuted,
  type WelcomeVoiceSession
} from '@/components/welcome/welcomeAudio'
import {
  countsBrowserTime,
  handoffKind,
  introDestination
} from '@/components/welcome/welcomeRoute'

// The store URLs are build-time env constants, so the browser lane's step
// list can be fixed once at module level: no listing in any store → no
// extension step, and that lane behaves exactly as it did before the step
// existed.
const EXTENSION_STEP_ENABLED = isExtensionInstallEnabled()

// Before paint in the browser; the server has no layout phase and would warn.
const useClientLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

// ?next= comes from the ExtensionGate bounce and restores where the user
// was headed once the gate passes. Only same-origin paths may ride it:
// reject anything that doesn't start with a single "/" so it can never
// become an open redirect.
function sanitizeNextPath(raw: string | null): string | null {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return null
  return raw
}

// The questionnaire shared by every solo lane; what follows tools is a
// function of the chosen count mode.
const QUESTION_STEPS: Stage[] = [
  'mode',
  'count',
  'privacy',
  'role',
  'goal',
  'tools'
]

// The solo path branches after the questionnaire: browser accounts get the
// extension wall (when a store listing is live), token accounts get the
// agent-link stage, and 'both' runs the wall first and the agent second —
// the wall is mandatory, the agent stage has its own escape. Null (nothing
// picked yet) walks the pre-redesign browser lane.
function soloSteps(countMode: CountMode | null): Stage[] {
  const mode = countMode ?? 'browser'
  switch (mode) {
    case 'browser':
      return EXTENSION_STEP_ENABLED
        ? [...QUESTION_STEPS, 'extension']
        : [...QUESTION_STEPS]
    case 'tokens':
      return [...QUESTION_STEPS, 'agent']
    case 'both':
      return EXTENSION_STEP_ENABLED
        ? [...QUESTION_STEPS, 'extension', 'agent']
        : [...QUESTION_STEPS, 'agent']
    default: {
      const exhaustive: never = mode
      return exhaustive
    }
  }
}

const TEAM_STEPS: Stage[] = ['mode', 'team']

// Every stage the dev jumper can reach — deliberately the full union, not
// the active path, so all four onboarding lanes can be walked without
// re-answering the questionnaire each time.
const DEV_STAGES: Stage[] = [
  'intro',
  'mode',
  'team',
  'count',
  'privacy',
  'role',
  'goal',
  'tools',
  ...(EXTENSION_STEP_ENABLED ? (['extension'] as Stage[]) : []),
  'agent'
]

const AMBIENCE_AUDIO_PATH = '/audio/deeper-into-it.mp3'

// The intro stage can't advance until the onboarding status fetch
// settles; if it hangs (stalled proxy, dead connection), abort here so
// the catch marks the status known and the page fails open into the
// wizard — same fallback as a fetch error.
const ONBOARDING_STATUS_TIMEOUT_MS = 10_000

// The brand moment's floor. Both intro timers respect it: the main timer
// fires at exactly this point, and the safety re-check (signals settling
// late) waits out whatever remains of it before advancing. A resume the
// extension stage triggered itself (fastResume) drops the floor to zero:
// that reload should read as one dark beat, not a replayed brand moment.
const MIN_INTRO_MS = 1200
const INTRO_RECHECK_MS = 200

// metadata.top_tools as the onboarding POST stored it — the ids the tools
// stage validates against, nothing else.
function parseSavedTools(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((t): t is string => typeof t === 'string')
    : []
}

export default function WelcomePage() {
  const router = useRouter()
  const [stage, setStage] = useState<Stage>('intro')
  // The GSAP stage swap: goTo() parks the target here, a leave tween runs
  // on the current stage, and its onComplete commits the swap. Reduced
  // motion (and the intro, which has no keyed wrapper) commits instantly.
  const [pendingStage, setPendingStage] = useState<Stage | null>(null)
  const [mode, setMode] = useState<string | null>(null)
  const [countMode, setCountMode] = useState<CountMode | null>(null)
  // count_mode from saved onboarding metadata — lets a returning user's
  // gate verdict (and step list) branch without re-walking the count stage.
  const [savedCountMode, setSavedCountMode] = useState<CountMode | null>(null)
  const [role, setRole] = useState<string | null>(null)
  const [goal, setGoal] = useState<string | null>(null)
  const [topTools, setTopTools] = useState<string[]>([])
  // Yearly leads, same as every other team surface: the honest default is
  // the best deal.
  const [teamTerm, setTeamTerm] = useState<BillingTerm>('yearly')
  const [saving, setSaving] = useState(false)
  const [alreadyOnboarded, setAlreadyOnboarded] = useState(false)
  const [statusKnown, setStatusKnown] = useState(false)
  const [extensionLinked, setExtensionLinked] = useState(false)
  // Whether the server had tracked score for this account on arrival; null
  // when it couldn't say. Tells a returning player from a new one.
  const [signalVerified, setSignalVerified] = useState<boolean | null>(null)
  // The account's numeric id, from the onboarding GET. The extension
  // stage registers the device against it; null until the status lands.
  const [userId, setUserId] = useState<number | null>(null)
  // metadata.top_tools for a returning user, who never walks the tools
  // stage this session — orders the extension stage's first-prompt buttons.
  const [savedTopTools, setSavedTopTools] = useState<string[]>([])
  // From saved onboarding metadata; team buyers pass the extension gate.
  // Anything that is not strictly 'team' counts as solo.
  const [accountType, setAccountType] = useState<'solo' | 'team'>('solo')
  // UA sniffing must wait for the client — SSR only ever renders the
  // intro, which doesn't read this.
  const [capableBrowser, setCapableBrowser] = useState(false)
  const [onPhone, setOnPhone] = useState(false)
  // Decides which store and which toolbar the extension stage shows.
  const [browserFamily, setBrowserFamily] =
    useState<ExtensionBrowserFamily | null>(null)
  // The running Chromium fork (Brave, Edge, Arc…), so copy can name it.
  const [forkName, setForkName] = useState<ChromiumForkName | null>(null)
  const [devMode, setDevMode] = useState(false)
  // The beat on screen inside a setup stage, reported up for the step cue.
  const [extensionPhase, setExtensionPhase] = useState<ExtensionPhase>('install')
  const [agentPhase, setAgentPhase] = useState<AgentPhase | null>('install')
  // ?dev=1 only: forces a beat of the extension stage.
  const [devExtensionPhase, setDevExtensionPhase] =
    useState<ExtensionPhase | null>(null)
  // The agent stage's phase booleans, lifted here so session resume can
  // persist and restore them across a reload.
  const [agentProgress, setAgentProgress] =
    useState<AgentProgressSnapshot>(EMPTY_AGENT_PROGRESS)
  // The extension stage's memory (store visit, self-reloads, pin ack),
  // lifted for the same reason — its own reconnect reload depends on it.
  const [extensionProgress, setExtensionProgress] =
    useState<ExtensionProgressSnapshot>(EMPTY_EXTENSION_PROGRESS)
  const devRequestedRef = useRef(false)
  const nextPathRef = useRef<string | null>(null)
  const tokenSetupRef = useRef(false)
  // True when the saved snapshot was written by the extension stage right
  // before it reloaded: both intro timers then skip the brand moment.
  const fastResumeRef = useRef(false)
  const [reconnecting, setReconnecting] = useState(false)
  const [audioMuted, setAudioMuted] = useState(false)
  // When the intro was first painted — the safety timer below measures its
  // remaining minimum against this.
  const introStartedAtRef = useRef(Date.now())
  const ambienceAudioRef = useRef<HTMLAudioElement | null>(null)
  const voiceSessionRef = useRef<WelcomeVoiceSession | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const swapRef = useRef<HTMLDivElement>(null)
  // One detection loop for the whole page: the intro verdict and the
  // extension stage both read it, and it keeps polling until detected.
  // The identity it returns is what tells "installed" from "linked to this
  // account"; refresh() re-asks after the stage registers the device.
  const { detected, checked, identity, refresh } =
    useExtensionDetection(EXTENSION_STEP_ENABLED)

  const goTo = useCallback((next: Stage) => setPendingStage(next), [])

  // Stage leave: fast and downward-out, then commit the swap. The tween is
  // created inside useGSAP so it lives in the component's context (killed
  // on unmount); revertOnUpdate discards a stale leave if the target
  // changes mid-flight.
  useGSAP(
    () => {
      if (!pendingStage) return
      const commit = () => {
        setStage(pendingStage)
        setPendingStage(null)
        // The next stage always starts from the top; smooth unless motion
        // is reduced, in which case it snaps.
        window.scrollTo({
          top: 0,
          behavior: welcomeMotionReduced() ? 'auto' : 'smooth'
        })
      }
      const el = swapRef.current
      if (!el || welcomeMotionReduced()) {
        commit()
        return
      }
      gsap.set(el, { pointerEvents: 'none' })
      gsap.to(el, {
        autoAlpha: 0,
        y: -8,
        duration: 0.22,
        ease: 'power2.in',
        overwrite: true,
        onComplete: commit
      })
    },
    { scope: rootRef, dependencies: [pendingStage], revertOnUpdate: true }
  )

  // Stage entrance: the wrapper rises in and every `.card-enter` child
  // staggers after it — the GSAP replacement for the old CSS crossfade and
  // per-card animation-delay. Reduced motion renders the resting state.
  useGSAP(
    () => {
      if (stage === 'intro' || welcomeMotionReduced()) return
      const el = swapRef.current
      if (!el) return
      const tl = gsap.timeline({ defaults: { ease: CRIBBLE_EASE } })
      tl.fromTo(
        el,
        { autoAlpha: 0, y: 8 },
        { autoAlpha: 1, y: 0, duration: 0.26 }
      )
      const cards = gsap.utils.toArray<HTMLElement>('.card-enter', el)
      if (cards.length > 0) {
        // y + autoAlpha only — an entrance scale rasterizes text mid-tween
        // and shimmers. clearProps hands the cards back to class-driven
        // styling afterwards, so .ui-press:active isn't overridden by a
        // leftover inline transform.
        tl.fromTo(
          cards,
          { autoAlpha: 0, y: 10 },
          {
            autoAlpha: 1,
            y: 0,
            duration: 0.46,
            stagger: 0.045,
            clearProps: 'transform,opacity,visibility'
          },
          '<0.08'
        )
      }
    },
    { scope: rootRef, dependencies: [stage] }
  )

  useEffect(() => {
    // No src yet: constructing with the URL (plus preload) would start
    // the 1.2MB download on mount, even for users who bounce straight to
    // the dashboard. The src is attached on the first play attempt below.
    const ambience = new Audio()
    ambience.loop = true
    ambience.volume = WELCOME_AMBIENCE_VOLUME
    ambience.preload = 'none'
    ambienceAudioRef.current = ambience
    return () => {
      ambience.pause()
      ambience.currentTime = 0
      ambienceAudioRef.current = null
    }
  }, [])

  useEffect(() => {
    const ambience = ambienceAudioRef.current
    if (!ambience) return
    if (stage !== 'intro') {
      // First play attempt attaches the src — this, not mount, is what
      // starts the download. Later stage changes leave it in place.
      if (!ambience.src) ambience.src = AMBIENCE_AUDIO_PATH
      ambience.play().catch(() => {
        // Browser autoplay policies may block until user gesture.
      })
    }
  }, [stage])

  // Stored audio mute flags (Appearance → Sound), kept in step across tabs.
  useEffect(() => {
    const syncMuted = () => setAudioMuted(readWelcomeAudioMuted())
    syncMuted()
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || isWelcomeAudioMuteKey(event.key)) syncMuted()
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  // One voice session per visit; it owns its Audio element and any pending
  // gesture listeners, and disposes both on unmount.
  useEffect(() => {
    const session = createWelcomeVoiceSession({
      createAudio: () => new Audio(),
      getAmbience: () => ambienceAudioRef.current,
      target: window
    })
    voiceSessionRef.current = session
    return () => {
      session.dispose()
      if (voiceSessionRef.current === session) voiceSessionRef.current = null
    }
  }, [])

  // Read once, before the intro timers below are armed (effect order), and
  // before paint, so the reload doesn't replay the greeting.
  useClientLayoutEffect(() => {
    fastResumeRef.current = loadWelcomeProgress()?.fastResume === true
    setReconnecting(fastResumeRef.current)
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    devRequestedRef.current = params.has('dev')
    nextPathRef.current = sanitizeNextPath(params.get('next'))
    tokenSetupRef.current = readTokenSetupRequest(params)
    setCapableBrowser(isExtensionCapableBrowser())
    setOnPhone(isPhoneOrTablet())
    setBrowserFamily(currentExtensionBrowserFamily())
  }, [])

  // Read again on each stage: Arc only shows itself once it has themed the
  // page, which can be after the first paint.
  useEffect(() => {
    setForkName(currentChromiumForkName())
  }, [stage])

  useEffect(() => {
    let cancelled = false
    // Abort a hung request after 10s: the rejection lands in the catch
    // below, which fail-opens exactly like a network error, so the intro
    // always advances.
    const controller = new AbortController()
    const timeoutId = window.setTimeout(
      () => controller.abort(),
      ONBOARDING_STATUS_TIMEOUT_MS
    )
    fetch('/api/user/onboarding', {
      credentials: 'include',
      signal: controller.signal
    })
      .then(async (r) => {
        if (r.status === 401 || r.status === 403) {
          return { unauthenticated: true }
        }
        return r.ok ? r.json() : null
      })
      .then((data) => {
        if (cancelled) return
        if (data?.unauthenticated) {
          router.replace('/login')
          return
        }
        // ?dev=1 (stage jumper + replay) only works in local development —
        // never for any account in production.
        const dev = devRequestedRef.current && process.env.NODE_ENV === 'development'
        setDevMode(dev)
        if (data?.onboarded && !dev) setAlreadyOnboarded(true)
        setExtensionLinked(data?.extensionLinked === true)
        setSignalVerified(parseSignalVerified(data))
        setUserId(typeof data?.userId === 'number' ? data.userId : null)
        setAccountType(data?.metadata?.account_type === 'team' ? 'team' : 'solo')
        setSavedCountMode(parseCountMode(data?.metadata?.count_mode))
        setSavedTopTools(parseSavedTools(data?.metadata?.top_tools))
        setStatusKnown(true)
      })
      .catch(() => {
        if (!cancelled) setStatusKnown(true)
      })
      .finally(() => {
        window.clearTimeout(timeoutId)
      })
    return () => {
      cancelled = true
      window.clearTimeout(timeoutId)
    }
  }, [router])

  // The intro can branch as soon as the API status lands — except for
  // onboarded users behind a live extension step, who also need the first
  // handshake attempt settled before the gate verdict means anything.
  const gateReady =
    statusKnown && (!alreadyOnboarded || !EXTENSION_STEP_ENABLED || checked)

  // A live count-mode pick (this session) wins over the saved one.
  const effectiveCountMode = countMode ?? savedCountMode

  // signedIn is a given here: the status fetch above bounces unauthenticated
  // visitors to /login before the verdict is ever consulted.
  const verdict = evaluateExtensionGate({
    enabled: EXTENSION_STEP_ENABLED,
    signedIn: true,
    capableBrowser,
    detected,
    linked: extensionLinked,
    accountType,
    countMode: effectiveCountMode
  })

  // Leaving the flow is the one moment saved progress dies — a finished
  // session must never resume.
  const finish = useCallback(() => {
    clearWelcomeProgress()
    router.replace(nextPathRef.current ?? '/dashboard')
  }, [router])

  // Terminal navigation for the agent stage, which knows its own
  // destinations (Burn Board vs token dashboard).
  const finishTo = useCallback(
    (path: string) => {
      clearWelcomeProgress()
      router.replace(path)
    },
    [router]
  )

  // Restore a saved session: answers first, then the jump — the steps memo
  // recomputes from the restored count mode before the swap lands. The
  // fastResume flag is consumed here: it bought this one intro-less
  // resume and must not buy the next reload one too.
  const resumeFrom = useCallback(
    (saved: WelcomeProgress) => {
      setMode(saved.mode)
      setCountMode(saved.countMode)
      setRole(saved.role)
      setGoal(saved.goal)
      setTopTools(saved.topTools)
      setAgentProgress(saved.agent)
      setExtensionProgress(saved.extension)
      if (saved.fastResume) saveWelcomeProgress({ ...saved, fastResume: false })
      goTo(saved.stage)
    },
    [goTo]
  )

  // Shared routing verdict for leaving the intro. The voice session reads
  // the same decision so it never greets an already-onboarded visitor who
  // is about to bounce straight out of /welcome.
  const resolveIntroRoute = useCallback(() => {
    const saved = loadWelcomeProgress()
    // A saved extension stage is only real while the store listing is live.
    const resumable =
      saved !== null &&
      (!devMode || saved.fastResume) &&
      (saved.stage !== 'extension' || EXTENSION_STEP_ENABLED)
        ? saved
        : null
    const destination = introDestination({
      alreadyOnboarded,
      saved: resumable && { stage: resumable.stage, fresh: isProgressFresh(resumable) },
      verdict,
      tokenSetupRequested: tokenSetupRef.current,
      onPhone,
      needsExtension:
        EXTENSION_STEP_ENABLED && countsBrowserTime(accountType, effectiveCountMode),
      signalVerified
    })
    return { destination, resumable }
  }, [
    alreadyOnboarded,
    devMode,
    verdict,
    onPhone,
    accountType,
    effectiveCountMode,
    signalVerified
  ])

  // Where the user goes once the intro settles. Resume beats replay: a
  // reload mid-flow restores the saved answers and lands back on the saved
  // stage. Dev mode replays from scratch — except after a reload the
  // extension stage triggered itself (fastResume), which has to land back
  // on the stage or the reconnect could never be exercised with ?dev=1.
  const leaveIntro = useCallback(() => {
    const { destination, resumable } = resolveIntroRoute()
    switch (destination) {
      case 'questions':
        goTo('mode')
        return
      case 'resume':
        if (resumable) resumeFrom(resumable)
        else goTo('mode')
        return
      case 'extension':
      case 'agent':
        goTo(destination)
        return
      case 'leave':
        finish()
        return
      default: {
        const exhaustive: never = destination
        return exhaustive
      }
    }
  }, [resolveIntroRoute, finish, goTo, resumeFrom])

  // Feed route + mute state into the one-per-visit voice session. It starts
  // once on the intro moment, or once on the first gesture on /welcome if
  // autoplay rejected the initial attempt.
  useEffect(() => {
    const session = voiceSessionRef.current
    if (!session) return
    session.update({
      stage,
      reconnecting: reconnecting || fastResumeRef.current,
      statusKnown,
      destination: statusKnown ? resolveIntroRoute().destination : null,
      muted: audioMuted || readWelcomeAudioMuted()
    })
  }, [stage, statusKnown, reconnecting, audioMuted, resolveIntroRoute])

  // After the intro moment, branch on onboarding status + gate verdict.
  // A self-triggered resume skips the moment entirely.
  useEffect(() => {
    if (stage !== 'intro') return
    const minMs = fastResumeRef.current ? 0 : MIN_INTRO_MS
    const id = setTimeout(() => {
      if (!gateReady) return // signals haven't settled yet — retry tick below
      leaveIntro()
    }, minMs)
    return () => clearTimeout(id)
  }, [stage, gateReady, leaveIntro])

  // Safety: if the signals settle outside the main timer's tick, still
  // advance — but never cut the brand moment short. Waiting only the
  // recheck delay used to race the minimum on fast connections and cut
  // the intro to half a second.
  useEffect(() => {
    if (stage !== 'intro' || !gateReady) return
    const elapsed = Date.now() - introStartedAtRef.current
    const wait = fastResumeRef.current
      ? 0
      : Math.max(INTRO_RECHECK_MS, MIN_INTRO_MS - elapsed)
    const t = setTimeout(leaveIntro, wait)
    return () => clearTimeout(t)
  }, [stage, gateReady, leaveIntro])

  // Persist every answer and the current stage as they change, so nothing
  // ever restarts from scratch. Session-scoped; the intro saves nothing.
  // fastResume is only ever written by reconnect() below, right before
  // its reload — a normal save always clears it.
  useEffect(() => {
    if (devMode || stage === 'intro') return
    saveWelcomeProgress({
      stage,
      mode,
      countMode,
      role,
      goal,
      topTools,
      agent: agentProgress,
      extension: extensionProgress,
      fastResume: false,
      savedAt: Date.now()
    })
  }, [
    devMode,
    stage,
    mode,
    countMode,
    role,
    goal,
    topTools,
    agentProgress,
    extensionProgress
  ])

  // Active path. The `stage === 'team'` clause keeps the team list in
  // force during the leave animation after "Continue solo instead" flips
  // the mode — the counter must never dereference a stage that just left
  // the path. The wall and agent stages pin to a solo list that actually
  // contains them: an onboarded user can be routed straight to either one
  // (gate bounce, dev jumper) without a count mode picked this session.
  const steps = useMemo<Stage[]>(() => {
    if (stage === 'extension') {
      const list = soloSteps(effectiveCountMode)
      return list.includes('extension') ? list : soloSteps('browser')
    }
    if (stage === 'agent') {
      const list = soloSteps(effectiveCountMode)
      return list.includes('agent') ? list : soloSteps('tokens')
    }
    return stage === 'team' || mode === 'team'
      ? TEAM_STEPS
      : soloSteps(effectiveCountMode)
  }, [stage, mode, effectiveCountMode])

  const advance = useCallback(() => {
    const idx = steps.indexOf(stage)
    const next = steps[idx + 1]
    if (next) goTo(next)
  }, [steps, stage, goTo])

  const back = useCallback(() => {
    const idx = steps.indexOf(stage)
    if (idx > 0) goTo(steps[idx - 1])
  }, [steps, stage, goTo])

  // Everything answered so far. Failures are swallowed on purpose — we'd
  // rather land the user than block them on this write.
  const saveAnswers = useCallback(
    async (nextCountMode: CountMode | null) => {
      if (devMode) return
      try {
        await fetch('/api/user/onboarding', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            role,
            goal,
            topTools,
            accountType: mode,
            countMode: nextCountMode,
            newsletter: false
          })
        })
      } catch {
        // see above
      }
    },
    [role, goal, topTools, mode, devMode]
  )

  // Save, then whatever the chosen lane puts after the questionnaire —
  // the extension wall, the agent link, or the dashboard directly. Saving
  // first means onboarding is already persisted even if the user bails on
  // a setup stage.
  const submit = useCallback(async () => {
    if (saving) return
    setSaving(true)
    await saveAnswers(countMode)
    const next = steps[steps.indexOf('tools') + 1]
    if (next) {
      setSaving(false)
      goTo(next)
    } else {
      finish()
    }
  }, [countMode, saving, saveAnswers, steps, finish, goTo])

  // The team lane's CTA: save-first (accountType lands even if the buyer
  // bails at Dodo), then a plain browser navigation to the checkout
  // route — it redirects to Dodo's hosted page, which router.push can't.
  const teamCheckout = useCallback(async () => {
    if (saving) return
    setSaving(true)
    if (!devMode) {
      try {
        await fetch('/api/user/onboarding', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            accountType: 'team',
            role: null,
            goal: null,
            topTools: [],
            newsletter: false
          })
        })
      } catch {
        // intentionally swallow — we'd rather open checkout than block them
      }
    }
    // saving stays true: the page is navigating away, and re-enabling the
    // button would just invite double-checkouts.
    window.location.href = `/api/checkout?type=team_${teamTerm}`
  }, [saving, devMode, teamTerm])

  // The escape hatch on the team stage: rejoin the solo path at the count
  // stage, so the signal choice is still made. steps recomputes to the
  // solo list once the swap lands on it.
  const continueSolo = useCallback(() => {
    setMode('solo')
    goTo('count')
  }, [goTo])

  // SKIP bails on the questionnaire but can't bypass the extension wall —
  // the (app) gate would just bounce back here, so land on the install
  // stage directly instead of looping through the dashboard. A tokens lane
  // still gets its agent stage (which has its own "Do this later" escape).
  // Skipping still counts as onboarding: fire the same save the completion
  // path makes (with whatever was answered so far) so onboarded_at is set
  // and the wizard doesn't replay on every future login. Fire-and-forget —
  // moving the user along matters more than the write.
  const skip = useCallback(() => {
    void saveAnswers(countMode)
    const list = soloSteps(effectiveCountMode)
    const next = list[list.indexOf('tools') + 1]
    if (next) {
      goTo(next)
      return
    }
    finish()
  }, [countMode, effectiveCountMode, saveAnswers, goTo, finish])

  // A first-run 'both' user continues from the wall to the agent stage; an
  // onboarded user bounced here by the gate goes straight through to the
  // app once the extension is linked. Only meaningful while the active
  // list actually contains the wall.
  const extensionIdx = steps.indexOf('extension')
  const extensionNext =
    alreadyOnboarded || extensionIdx === -1
      ? null
      : steps[extensionIdx + 1] ?? null

  const extensionDone = useCallback(() => {
    if (extensionNext) goTo(extensionNext)
    else finish()
  }, [extensionNext, goTo, finish])

  // The way on from the extension stage where the extension can't install
  // (phones, Safari). A browser-only account switches to tokens, since
  // nothing else could ever count for it here; 'both' already has tokens.
  const trackTokens = useCallback(() => {
    if (effectiveCountMode !== 'both') {
      setCountMode('tokens')
      void saveAnswers('tokens')
    }
    goTo('agent')
  }, [effectiveCountMode, saveAnswers, goTo])

  // A setup stage this device can't run becomes a link to one that can.
  const handoff = handoffKind({ stage, onPhone, capableBrowser, detected })

  // Leaving a handoff counts as having read it, so the app doesn't open
  // with its own notice saying the same thing.
  const leaveHandoff = useCallback(() => {
    if (onPhone && userId !== null) dismissMobileNotice(userId)
    finish()
  }, [onPhone, userId, finish])

  const openLeaderboard = useCallback(() => finishTo('/leaderboard'), [finishTo])

  const patchExtensionProgress = useCallback(
    (patch: Partial<ExtensionProgressSnapshot>) => {
      setExtensionProgress((current) => ({ ...current, ...patch }))
    },
    []
  )

  // The extension can't reach a tab that was already open when it was
  // installed, so after a store visit one reload is genuinely required
  // for the handshake. The stage decides when; this persists first (with
  // the intro told to stand down and the reload counted) so resume lands
  // right back on the stage. Saved even in dev mode — leaveIntro honors
  // a fastResume snapshot there — so the flow can be walked with ?dev=1.
  const reconnect = useCallback(() => {
    if (stage !== 'intro') {
      saveWelcomeProgress({
        stage,
        mode,
        countMode,
        role,
        goal,
        topTools,
        agent: agentProgress,
        extension: {
          ...extensionProgress,
          autoReconnects: extensionProgress.autoReconnects + 1
        },
        fastResume: true,
        savedAt: Date.now()
      })
    }
    window.location.reload()
  }, [
    stage,
    mode,
    countMode,
    role,
    goal,
    topTools,
    agentProgress,
    extensionProgress
  ])

  const cue = stepCue({ stage, steps, handoff: handoff !== null, extensionPhase, agentPhase })

  return (
    <div ref={rootRef} className="ui-page min-h-screen">
      {process.env.NODE_ENV === 'development' && devMode && (
        <DevPanel
          stages={DEV_STAGES}
          stage={stage}
          onStage={(s) => {
            // Discard any in-flight leave tween so its commit can't yank
            // the jump back to a stale target.
            setPendingStage(null)
            setStage(s)
          }}
          phase={devExtensionPhase}
          onPhase={setDevExtensionPhase}
        />
      )}

      {stage === 'intro' ? (
        <IntroStage reconnecting={reconnecting} />
      ) : (
        <div className="mx-auto max-w-[1024px] px-5 sm:px-6">
          <TopBar onSkip={stage === 'extension' || stage === 'agent' ? null : skip} />

          <main className="pb-24 pt-6 lg:grid lg:grid-cols-[168px_minmax(0,1fr)] lg:gap-16 lg:pt-16">
            <div className="lg:pt-1">
              <StepCue {...cue} />
            </div>
            <div key={stage} ref={swapRef} className="min-w-0">
              {stage === 'mode' && (
                <ModeStage value={mode} onChange={setMode} onNext={advance} />
              )}
              {stage === 'team' && (
                <TeamStage
                  term={teamTerm}
                  onTermChange={setTeamTerm}
                  saving={saving}
                  onCheckout={() => void teamCheckout()}
                  onContinueSolo={continueSolo}
                  onBack={back}
                />
              )}
              {stage === 'count' && (
                <CountStage
                  value={effectiveCountMode}
                  onChange={setCountMode}
                  onNext={advance}
                  onBack={back}
                />
              )}
              {stage === 'privacy' && (
                <PrivacyStage countMode={effectiveCountMode} onNext={advance} onBack={back} />
              )}
              {stage === 'role' && (
                <RoleStage value={role} onChange={setRole} onNext={advance} onBack={back} />
              )}
              {stage === 'goal' && (
                <GoalStage value={goal} onChange={setGoal} onNext={advance} onBack={back} />
              )}
              {stage === 'tools' && (
                <ToolsStage
                  value={topTools}
                  onChange={setTopTools}
                  onSubmit={submit}
                  onBack={back}
                  saving={saving}
                  finalStep={steps[steps.indexOf('tools') + 1] === undefined}
                />
              )}
              {handoff !== null && (
                <WelcomeHandoff
                  kind={handoff}
                  tokensAlreadyOn={effectiveCountMode === 'both'}
                  onTrackTokens={trackTokens}
                  onTokensLater={() => finishTo('/dashboard/tokens')}
                  onLeave={alreadyOnboarded ? leaveHandoff : null}
                />
              )}
              {stage === 'extension' && handoff === null && (
                <ExtensionStage
                  userId={userId}
                  statusKnown={statusKnown}
                  identity={identity}
                  detected={detected}
                  checked={checked}
                  refresh={refresh}
                  browserFamily={browserFamily}
                  forkName={forkName}
                  returningPlayer={alreadyOnboarded && signalVerified === true}
                  finalStep={extensionNext === null}
                  topTools={topTools.length > 0 ? topTools : savedTopTools}
                  progress={extensionProgress}
                  onProgress={patchExtensionProgress}
                  onPhase={setExtensionPhase}
                  onDone={extensionDone}
                  onLeaderboard={openLeaderboard}
                  onReconnect={reconnect}
                  devPhaseOverride={devMode ? devExtensionPhase : null}
                />
              )}
              {stage === 'agent' && handoff === null && (
                <AgentLinkStage
                  initialProgress={agentProgress}
                  onProgress={setAgentProgress}
                  onPhase={setAgentPhase}
                  onFinish={finishTo}
                />
              )}
            </div>
          </main>
        </div>
      )}
    </div>
  )
}

/** Where the user is, in the one list the page shows. The questions list
 *  every stop on the chosen path; a setup stage lists its own steps. */
function stepCue(input: {
  stage: Stage
  steps: Stage[]
  handoff: boolean
  extensionPhase: ExtensionPhase
  agentPhase: AgentPhase | null
}): { steps: readonly CueStep[]; current: number; finished: boolean } {
  if (input.stage === 'extension' && !input.handoff) {
    return {
      steps: EXTENSION_PHASES,
      current: phaseIndex(input.extensionPhase),
      finished: input.extensionPhase === 'reveal'
    }
  }
  if (input.stage === 'agent' && !input.handoff) {
    const current = AGENT_PHASES.findIndex((p) => p.id === input.agentPhase)
    return current === -1
      ? { steps: AGENT_PHASES, current: AGENT_PHASES.length - 1, finished: true }
      : { steps: AGENT_PHASES, current, finished: false }
  }
  return {
    steps: input.steps.flatMap((id) =>
      id === 'intro' ? [] : [{ id, label: STAGE_LABELS[id] }]
    ),
    current: Math.max(0, input.steps.indexOf(input.stage)),
    finished: false
  }
}

function TopBar({
  onSkip
}: {
  /** null hides the button — the extension step is mandatory and the agent
   *  stage carries its own "Do this later". */
  onSkip: (() => void) | null
}) {
  return (
    <header className="flex h-16 items-center justify-between">
      <span className="flex items-center gap-2.5 text-[15px] font-semibold tracking-[-0.01em]">
        <LiquidMark size={24} still />
        Cribble
      </span>
      <div className="-mr-3 flex items-center">
        <ThemeToggle variant="icon" />
        {onSkip && (
          <button
            type="button"
            onClick={onSkip}
            className="ui-press ui-icon-btn w-auto px-3 text-[14px] font-medium"
          >
            Skip
          </button>
        )}
      </div>
    </header>
  )
}

/** The brand moment that covers the status fetch. */
function IntroStage({ reconnecting }: { reconnecting: boolean }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-5 pb-16">
      {reconnecting ? (
        <div className="ui-rise" style={{ ['--ui-delay' as string]: '300ms' }}>
          <StatusLine kind="waiting" title="Connecting to the extension" />
        </div>
      ) : (
        <>
          <span className="ui-rise flex" style={{ ['--ui-delay' as string]: '120ms' }}>
            <LiquidMark size={72} title="Cribble" />
          </span>
          <h1 className="ui-rise ui-title mt-6" style={{ ['--ui-delay' as string]: '210ms' }}>
            Welcome to Cribble
          </h1>
        </>
      )}
    </main>
  )
}
