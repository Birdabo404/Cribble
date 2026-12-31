import { cookies, headers } from 'next/headers'
import Link from 'next/link'
import SpaceBackdrop from '@/components/SpaceBackdrop'
import { ThemeToggle } from '@/components/ThemeToggle'
import { LiquidMark } from '@/components/brand/LiquidMark'
import { resolveShareOrigin } from '@/lib/appUrl'
import { googleConfig } from '@/lib/auth/google'
import { LAST_PROVIDER_COOKIE, parseLastProvider } from '@/lib/auth/lastProvider'
import { isMobileUserAgent } from '@/lib/mobileUserAgent'
import { qrMatrix } from '@/lib/qrMatrix'
import { linkableInvite, loginUrl } from '@/lib/signupIntent'
import type { PhoneView } from './DesktopHandoff'
import type { InvitePrefill } from './InviteKeyField'
import { loginErrorMessage } from './loginErrors'
import { LoginPanel } from './LoginPanel'
import './login.css'

// The orbit ring's chords, as rotations about its centre. 111 of them put
// five 3px dashes on each chord at the ring's full 1060px size, and keep a
// chord within a quarter pixel of the true arc.
const ORBIT_CHORDS = Array.from({ length: 111 }, (_, i) =>
  Number(((i * 360) / 111).toFixed(3))
)

type SearchParams = Record<string, string | string[] | undefined>

function readParam(params: SearchParams, name: string): string | null {
  const value = params[name]
  return (Array.isArray(value) ? value[0] : value) ?? null
}

function readPhoneView(value: string | null): PhoneView {
  return value === 'signin' || value === 'tokens' ? value : 'handoff'
}

/** A link's invite wins over one left in the cookie by an earlier attempt.
 *  Neither is checked here: that belongs to the rate-limited validate route,
 *  or this page would let anyone test codes at will. */
function readPrefill(linked: string | null, stored: string | null): InvitePrefill | null {
  if (linked) return { code: linked, source: 'link' }
  if (stored) return { code: stored, source: 'cookie' }
  return null
}

export default async function LoginPage({
  searchParams
}: {
  searchParams: Promise<SearchParams>
}) {
  const [params, requestHeaders, cookieStore] = await Promise.all([
    searchParams,
    headers(),
    cookies()
  ])
  const prefill = readPrefill(
    linkableInvite(readParam(params, 'invite')),
    linkableInvite(cookieStore.get('cribble_invite')?.value)
  )
  const invite = prefill?.code ?? null
  const url = loginUrl(resolveShareOrigin(), { invite })
  const lastUsed = parseLastProvider(cookieStore.get(LAST_PROVIDER_COOKIE)?.value)

  return (
    <main className="dossier-canvas relative min-h-screen bg-background text-foreground selection:bg-accent/20">
      <SpaceBackdrop />

      {/* ── atmosphere: orbit ring + planet limb on the horizon ── */}
      <div aria-hidden className="pointer-events-none absolute inset-0 z-[1] overflow-hidden">
        {/* slowly rotating dashed orbit behind the panel. The ring is laid
            out as short straight chords instead of one dashed circular
            border: Firefox re-rasterizes a rotating element at its full
            1060px box on every frame (a border, an SVG stroke and a canvas
            all measured the same way), while a ring of 30px strips is only
            ever a handful of tiny quads. The star's halo is a gradient
            rather than a box-shadow for the same reason. */}
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
          <div
            className="lg-orbit relative"
            style={{ width: 'min(1060px, 150vw)', aspectRatio: '1' }}
          >
            {ORBIT_CHORDS.map((angle) => (
              <span
                key={angle}
                className="lg-orbit-chord"
                style={{ transform: `rotate(${angle}deg)` }}
              />
            ))}
            <span
              className="absolute left-1/2 top-0 h-[15px] w-[15px] -translate-x-1/2 -translate-y-1/2 rounded-full"
              style={{
                background:
                  'radial-gradient(circle, rgb(var(--star-rgb) / 0.8) 1.5px, rgb(var(--star-rgb) / 0.06) 2px, rgb(var(--star-rgb) / 0.023) 4.5px, rgb(var(--star-rgb) / 0) 7.5px)'
              }}
            />
          </div>
        </div>

        {/* dawn glow rising from below the fold */}
        <div
          className="absolute inset-x-0 bottom-0 h-[46vh]"
          style={{
            background:
              'radial-gradient(88% 100% at 50% 118%, rgb(var(--accent-rgb) / 0.09), rgb(var(--accent-rgb) / 0.028) 46%, transparent 72%)'
          }}
        />
        {/* planet limb — a vast circle whose top edge peeks over the bottom */}
        <div
          className="absolute left-1/2 aspect-square w-[300vw] max-w-none -translate-x-1/2 rounded-full"
          style={{
            top: '93vh',
            border: '1px solid rgb(var(--star-rgb) / 0.10)'
          }}
        />
        {/* the limb's light: accent glow lifting off the edge and a faint
            sheen just inside it. One gradient concentric with the circle
            above, in a strip only as tall as the visible arc — these were
            90px/60px box-shadows on the 300vw circle itself. */}
        <div
          className="absolute inset-x-0"
          style={{
            top: 'calc(93vh - 130px)',
            height: 'calc(9vw + 220px)',
            background:
              'radial-gradient(circle 150vw at 50% calc(130px + 150vw), rgb(var(--star-rgb) / 0) calc(100% - 90px), rgb(var(--star-rgb) / 0.005) calc(100% - 60px), rgb(var(--star-rgb) / 0.015) calc(100% - 30px), rgb(var(--star-rgb) / 0.025) 100%, rgb(var(--accent-rgb) / 0.037) 100%, rgb(var(--accent-rgb) / 0.025) calc(100% + 30px), rgb(var(--accent-rgb) / 0.008) calc(100% + 75px), rgb(var(--accent-rgb) / 0) calc(100% + 120px))'
          }}
        />
      </div>

      {/* ── chrome ── */}
      <header className="absolute inset-x-0 top-0 z-20 flex items-center justify-between px-5 py-5 sm:px-8 sm:py-6">
        <Link
          href="/"
          className="lg-focus flex min-h-[44px] items-center gap-2.5 font-mono text-sm font-semibold tracking-[0.4em] text-zinc-100"
        >
          <LiquidMark size={22} />
          <span>
            CRIBBLE<span className="text-accent">.</span>
          </span>
        </Link>
        <ThemeToggle className="min-h-[44px] sm:min-h-0" />
      </header>

      <LoginPanel
        mobile={isMobileUserAgent(requestHeaders.get('user-agent'))}
        phoneView={readPhoneView(readParam(params, 'view'))}
        returnedFromSignup={readParam(params, 'handoff') === 'desktop'}
        error={loginErrorMessage(readParam(params, 'error'))}
        prefill={prefill}
        handoffLink={{ url, invite, qr: qrMatrix(url) }}
        googleEnabled={googleConfig() !== null}
        lastUsed={lastUsed}
      />

      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 hidden items-center justify-between px-8 pb-6 font-mono text-[10px] tracking-[0.3em] text-zinc-600 sm:flex">
        <span className="lg-rise" style={{ ['--d' as string]: '160ms' }}>
          CRIBBLE · {new Date().getFullYear()}
        </span>
        <span className="lg-rise text-zinc-700" style={{ ['--d' as string]: '160ms' }}>
          {'// no bots beyond this point'}
        </span>
      </div>
    </main>
  )
}
