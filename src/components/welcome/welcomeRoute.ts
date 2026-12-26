// Where /welcome sends someone, as pure decisions: which stage follows the
// intro, and when a stage that needs a computer becomes a handoff to one.
import type { Stage } from '@/components/welcome/shared'
import type { CountMode } from '@/lib/countMode'
import type { ExtensionGateVerdict } from '@/lib/extensionInstall'

export type IntroDestination = 'questions' | 'resume' | 'extension' | 'agent' | 'leave'

export interface IntroRouteInput {
  alreadyOnboarded: boolean
  /** Saved progress worth resuming, if any. */
  saved: { stage: Stage; fresh: boolean } | null
  verdict: ExtensionGateVerdict
  /** Opened from the link the phone handoff sends to a computer. */
  tokenSetupRequested: boolean
  onPhone: boolean
  /** A solo account counting browser time while a listing is live. */
  needsExtension: boolean
  /** lib/firstSignal.ts, by way of the onboarding status; null is unknown. */
  signalVerified: boolean | null
}

export function introDestination(input: IntroRouteInput): IntroDestination {
  if (!input.alreadyOnboarded) return input.saved ? 'resume' : 'questions'
  // Onboarded is saved before the setup stages, so a reload on one of them
  // looks like a returning user. Put them back where they were.
  if (
    input.saved?.fresh &&
    (input.saved.stage === 'extension' || input.saved.stage === 'agent')
  ) {
    return 'resume'
  }
  if (input.tokenSetupRequested) return 'agent'
  switch (input.verdict) {
    case 'install':
      return 'extension'
    case 'allow':
      // Phones pass the gate because nothing can be installed on them. One
      // whose account has never tracked anything gets the handoff first.
      return input.onPhone && input.needsExtension && input.signalVerified === false
        ? 'extension'
        : 'leave'
    default: {
      const exhaustive: never = input.verdict
      return exhaustive
    }
  }
}

/** Why a setup stage can't run here. `phone-*` hands off to a computer;
 *  `browser` is a desktop browser with no store listing. */
export type HandoffKind = 'phone-extension' | 'phone-tokens' | 'browser'

export function handoffKind(input: {
  stage: Stage
  onPhone: boolean
  capableBrowser: boolean
  /** Sideloaded, or a listing newer than this build: run the real stage. */
  detected: boolean
}): HandoffKind | null {
  if (input.stage === 'agent') return input.onPhone ? 'phone-tokens' : null
  if (input.stage !== 'extension' || input.detected || input.capableBrowser) return null
  return input.onPhone ? 'phone-extension' : 'browser'
}

/** ?setup=tokens opens the agent stage on the computer the link was sent
 *  to, for an account that finished the questions on its phone. */
export const SETUP_PARAM = 'setup'
export const TOKEN_SETUP = 'tokens'

export function handoffPath(kind: HandoffKind): string {
  return kind === 'phone-tokens' ? `/welcome?${SETUP_PARAM}=${TOKEN_SETUP}` : '/welcome'
}

/** Whether nothing can count for this account without the extension. */
export function countsBrowserTime(
  accountType: 'solo' | 'team',
  countMode: CountMode | null
): boolean {
  return accountType === 'solo' && countMode !== 'tokens'
}
