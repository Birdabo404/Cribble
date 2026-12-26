'use client'

// What a setup stage becomes where it can't run: a link to open on a
// computer, and whatever still works on this device.
import { SendToLaptop } from '@/components/extension/SendToLaptop'
import { Button } from '@/components/ui/controls'
import { StageShell } from '@/components/welcome/shared'
import { handoffPath, type HandoffKind } from '@/components/welcome/welcomeRoute'
import { installableBrowserNames } from '@/lib/extensionInstall'

export interface HandoffCopy {
  title: string
  subtitle: string
  body: string
}

export function handoffCopy(kind: HandoffKind, browserNames: string): HandoffCopy {
  switch (kind) {
    case 'phone-extension':
      return {
        title: 'Finish setup on your laptop.',
        subtitle: 'The extension that counts your time in AI tools runs in a desktop browser.',
        body: `Open this link in ${browserNames} and sign in with the same account. Your answers are saved.`
      }
    case 'phone-tokens':
      return {
        title: 'Finish setup on your computer.',
        subtitle: 'Token counts come from a small CLI on the machine where you run your agents.',
        body: 'Open this link there and sign in with the same account. It takes you to the first command.'
      }
    case 'browser':
      return {
        title: 'Open Cribble in another browser.',
        subtitle: 'The extension that counts your time in AI tools doesn’t run in this one.',
        body: `Open this link in desktop ${browserNames} and sign in with the same account. Your answers are saved.`
      }
    default: {
      const exhaustive: never = kind
      return exhaustive
    }
  }
}

export function WelcomeHandoff({
  kind,
  tokensAlreadyOn,
  onTrackTokens,
  onTokensLater,
  onLeave
}: {
  kind: HandoffKind
  /** The 'both' lane: its token half needs no extension. */
  tokensAlreadyOn: boolean
  onTrackTokens: () => void
  onTokensLater: () => void
  /** Set for accounts that already have a dashboard to go back to. */
  onLeave: (() => void) | null
}) {
  const copy = handoffCopy(kind, installableBrowserNames())

  return (
    <StageShell title={copy.title} subtitle={copy.subtitle}>
      <div className="max-w-[560px]">
        <div className="card-enter ui-card p-5 sm:p-6">
          <p className="ui-body mb-5 text-ui-ink">{copy.body}</p>
          <SendToLaptop path={handoffPath(kind)} />
        </div>

        {kind === 'phone-tokens' ? (
          <Button className="card-enter mt-5 w-full sm:w-auto" onClick={onTokensLater}>
            Do this later
          </Button>
        ) : (
          <div className="card-enter mt-8">
            <h2 className="ui-heading">
              {tokensAlreadyOn ? 'Tokens don’t need the extension' : 'Use Claude Code, Codex or Cursor?'}
            </h2>
            <p className="ui-small mt-1">
              {tokensAlreadyOn
                ? 'You can set that half up now.'
                : 'Cribble can count their tokens without the extension.'}
            </p>
            <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
              <Button onClick={onTrackTokens}>
                {tokensAlreadyOn ? 'Set up tokens' : 'Track tokens instead'}
              </Button>
              {onLeave && <Button onClick={onLeave}>Go to dashboard</Button>}
            </div>
          </div>
        )}
      </div>
    </StageShell>
  )
}
