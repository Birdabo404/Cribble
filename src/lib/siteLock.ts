import { isJoinInvitePath } from './joinPath'

const TRUE_LIKE_VALUES = new Set(['1', 'true', 'yes', 'on'])

function normalizeFlag(value: string | undefined): string {
  return (value || '').trim().toLowerCase()
}

export function isSiteLocked(): boolean {
  // `SITE_LOCKED` is server-only and should be treated as source-of-truth.
  // We keep `NEXT_PUBLIC_SITE_LOCKED` as a fallback for compatibility.
  const serverFlag = normalizeFlag(process.env.SITE_LOCKED)
  if (serverFlag) {
    return TRUE_LIKE_VALUES.has(serverFlag)
  }

  const publicFlag = normalizeFlag(process.env.NEXT_PUBLIC_SITE_LOCKED)
  return TRUE_LIKE_VALUES.has(publicFlag)
}

// Static assets served from /public that pages need even while locked
// (e.g. the /login artwork, logos, badges, and the landing globe's
// geometry). Matched by file extension so the Next image optimizer's
// internal fetch of the source file also succeeds.
const STATIC_ASSET_RE = /\.(png|jpe?g|gif|webp|avif|svg|ico|mp3|mp4|webm|woff2?|geojson)$/i

const WRAP_USERNAME_RE_SOURCE = '[A-Za-z0-9_.-]{1,40}'

const WRAPPED_2026_PATH_RES = [
  new RegExp(`^/api/wrapped/2026(?:/${WRAP_USERNAME_RE_SOURCE})?/?$`),
  new RegExp(`^/wrapped/2026(?:/${WRAP_USERNAME_RE_SOURCE})?/?$`),
  new RegExp(
    `^/wrapped/2026/(?:opengraph-image|${WRAP_USERNAME_RE_SOURCE}/opengraph-image)(?:\\.png)?/?$`
  )
]

function isWrapped2026Path(pathname: string): boolean {
  return WRAPPED_2026_PATH_RES.some((re) => re.test(pathname))
}

export function isAllowedDuringLock(pathname: string, hasSession = false): boolean {
  if (pathname === '/') return true
  if (pathname === '/welcome' || pathname === '/login') return true
  // The one screen between a first Google sign-in and /welcome.
  if (pathname === '/signup/complete') return true
  // The screens locked sectors rewrite into — must stay reachable
  // themselves: /maintenance for sealed sectors, /restricted for
  // session-gated ones (the sign-in wall).
  if (pathname === '/maintenance') return true
  if (pathname === '/restricted') return true
  // Privacy policy is the Chrome Web Store listing's privacy URL and must
  // stay reachable while the site is locked.
  if (pathname === '/privacy') return true
  // The status observatory is public on purpose — it must answer exactly
  // when things look broken. Exact match on the API lane so nothing else
  // under /api/status… rides along (/api/device/status keeps its own
  // /api/device/ rule below).
  if (pathname === '/status') return true
  if (pathname === '/api/status') return true
  // Generated unfurl cards (file-convention opengraph-image routes) for
  // the public pages above. They carry no extension, so STATIC_ASSET_RE
  // does not catch them, and a locked rewrite hands crawlers the
  // /maintenance HTML as the image — every pasted link loses its card.
  // Exact matches: /u/** and /join/** cards ride their page rules.
  if (pathname === '/opengraph-image' || pathname === '/opengraph-image.png') return true
  if (pathname === '/status/opengraph-image' || pathname === '/status/opengraph-image.png') return true
  // Leaderboard visitor ticker (first-party pulse + heartbeat). Exact
  // match so nothing else under /api/analytics… rides along.
  if (pathname === '/api/analytics/visitors') return true
  if (pathname === '/api/analytics/hit') return true
  // 2026 wrapped: exact year 2026 API + page lanes (plus single-segment
  // handles and unfurl cards). Username pattern mirrors PROFILE_USERNAME_RE
  // in ./publicProfile without importing that module graph (it pulls Node
  // dns/http modules into Edge middleware via hangar card resolution).
  if (isWrapped2026Path(pathname)) return true
  // Referral share links redirect into /login and must work while locked.
  // Case-insensitive: /JOIN/CODE is a common mistype of the uppercase key.
  if (isJoinInvitePath(pathname)) return true
  if (pathname.startsWith('/audio/')) return true
  if (!pathname.startsWith('/api/') && STATIC_ASSET_RE.test(pathname)) return true
  if (pathname === '/dashboard' || pathname.startsWith('/dashboard/')) return true
  // Settings hub and bag are signed-in only while locked (same
  // session-presence gate as /shop). The billboard train API stays open
  // below — the ticker mounts on allowlisted shell pages.
  if (pathname === '/settings' || pathname.startsWith('/settings/')) return hasSession
  if (pathname === '/bag' || pathname.startsWith('/bag/')) return hasSession
  if (pathname === '/admin' || pathname.startsWith('/admin/')) return true
  if (pathname.startsWith('/api/admin/')) return true
  if (pathname === '/leaderboard' || pathname.startsWith('/leaderboard/')) return true
  // Public pilot profiles (+ the /profile redirect into your own).
  if (pathname === '/profile' || pathname.startsWith('/u/')) return true
  // The ticker's item train (announcements + hype). Exact match: the
  // paid sponsorship routes that used to live under /api/billboard/* are
  // gone, so nothing else under that prefix rides along.
  if (pathname === '/api/billboard') return true
  if (/^\/api\/waitlist\/?$/.test(pathname)) return true
  if (pathname.startsWith('/api/auth/')) return true
  // Season calendar backs the dashboard rail + leaderboard countdown, and
  // the cron backup trigger must stay reachable while locked.
  if (pathname === '/api/season') return true
  if (pathname === '/api/cron/season') return true
  if (pathname === '/api/cron/insights-rollup') return true
  if (pathname === '/api/cron/leaderboard-integrity') return true
  if (pathname === '/api/cron/cursor-profile-sync') return true
  // Dashboard/settings reads, agent key management, and delete ride the
  // signed-in app shell; cosmetics stays on its own lane below with the
  // shop/billing paths. Keep this exact so similarly prefixed user routes
  // do not bypass the private-beta lock.
  if (/^\/api\/user\/(onboarding|me|tools|activity|follow|profile|achievements|notifications|referral|settings|agent-keys|agent-sharing|token-usage|delete|cursor-profile)\/?$/.test(pathname)) return true
  // Agent token ingest is one exact API lane. Do not open the rest of the
  // /api/agent namespace while the private-beta lock is active.
  if (/^\/api\/agent\/usage\/?$/.test(pathname)) return true
  // Beta feedback comes from testers inside the locked app shell.
  if (/^\/api\/feedback\/?$/.test(pathname)) return true
  if (pathname.startsWith('/api/profile/')) return true
  if (pathname === '/api/leaderboard' || pathname.startsWith('/api/leaderboard/')) return true
  // Nav user search renders on allowlisted shell pages (/leaderboard, /u/*)
  // and exposes only public leaderboard-style identity fields behind the
  // standard API rate limit. Exact lane: nothing else under /api/users… opens.
  if (/^\/api\/users\/search\/?$/.test(pathname)) return true
  // ShareCard renders remote avatars through this same-origin proxy.
  // Blocking it while /leaderboard remains public makes html-to-image
  // reject the entire card, breaking copy, download, and POST ON X.
  if (/^\/api\/img\/card-proxy\/?$/.test(pathname)) return true
  if (pathname.startsWith('/api/extension/')) return true
  // Extension reconcile polling (GET /api/device/verify) must keep working
  // while the site is locked, same as the /api/extension/* sync path.
  if (pathname.startsWith('/api/device/')) return true
  // Payments must survive a site lock: Dodo webhook deliveries, checkout
  // creation, the billing portal, and the shop page checkout bounces land
  // on — plus the cosmetics read and the entitlement sync the shop calls.
  if (pathname === '/api/webhooks/dodo') return true
  if (pathname === '/api/checkout') return true
  if (pathname === '/api/portal') return true
  if (pathname === '/api/user/cosmetics') return true
  if (pathname === '/api/user/subscription/sync') return true
  // The storefront is for signed-in pilots only while the site is locked.
  // Cookie presence is the strongest signal the middleware can afford —
  // validating the token would cost a database round trip per request —
  // and a forged cookie only reveals the storefront shell: every lane
  // behind it (cosmetics, checkout, portal, sync) enforces real auth.
  if (pathname === '/shop') return hasSession
  // The Cribble Team pitch page is shared with companies while the beta
  // is locked — its checkout/API lanes are already open above.
  if (pathname === '/teams') return true
  // The team console is the Dodo checkout return URL
  // (/team?checkout=success&subscription_id=...) — a mid-lock Team purchase
  // must land on the live page so the entitlement sync runs, and the
  // roster/invite/membership API lanes back that page. Exact match plus
  // the '/team/' prefix, so nothing else under /te… rides along.
  if (pathname === '/team' || pathname.startsWith('/team/')) return true
  if (pathname.startsWith('/api/team/')) return true
  // The public recruitment board (the HIRING tab on /leaderboard, which
  // is allowlisted above) reads this one lane. The plural prefix is NOT
  // covered by the /api/team/ rule above, so it needs its own entry —
  // exact match, so nothing else that may ever land under /api/teams/…
  // rides along.
  if (pathname === '/api/teams/directory') return true
  return false
}
