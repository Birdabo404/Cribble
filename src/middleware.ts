import { NextRequest, NextResponse } from 'next/server'
import { canonicalizeJoinPathname } from '@/lib/joinPath'
import { isAllowedDuringLock, isSiteLocked } from '@/lib/siteLock'

export function middleware(request: NextRequest) {
  // Plain headers, NOT NextResponse.next().headers: NextResponse.next()
  // stamps x-middleware-next: 1, and copying that onto a terminal 404 /
  // rewrite / redirect / preflight tells Next's router to keep going to the
  // matched route handler instead of short-circuiting — which ran sealed
  // APIs under the lock's 404 status and returned the handler's JSON body.
  const headers = new Headers()
  const pathname = request.nextUrl.pathname
  const isApiRoute = pathname.startsWith('/api/')

  // Security Headers
  headers.set('X-Frame-Options', 'DENY')
  headers.set('X-Content-Type-Options', 'nosniff')
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  headers.set('X-XSS-Protection', '1; mode=block')
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')

  // CSP Header (Content Security Policy)
  // 'unsafe-eval' is only needed by Next.js dev tooling (fast refresh /
  // eval source maps). No production dependency evals code, so drop it there.
  const scriptSrc =
    process.env.NODE_ENV !== 'production'
      ? "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://va.vercel-scripts.com https://gc.zgo.at"
      : "script-src 'self' 'unsafe-inline' https://va.vercel-scripts.com https://gc.zgo.at"
  const csp = [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: https: blob:",
    // archive.org hosts the SLOPTOONS channel's public-domain cartoon reels:
    // download/<id>/<file> 302s to whichever storage node holds the item
    // — most live under *.us.archive.org, some under *.ca.archive.org —
    // so all three hosts must clear media-src for the <video> to stream.
    "media-src 'self' https://archive.org https://*.us.archive.org https://*.ca.archive.org",
    "connect-src 'self' https://*.supabase.co https://vitals.vercel-insights.com https://*.goatcounter.com",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'"
  ].join('; ')

  headers.set('Content-Security-Policy', csp)

  // /JOIN/CODE (any casing) → /join/CODE so the invite page matches and
  // the site-lock allowlist sees the canonical path. Do this before the
  // lock rewrite or uppercase links land on /maintenance.
  const canonicalJoin = canonicalizeJoinPathname(pathname)
  if (canonicalJoin) {
    const url = request.nextUrl.clone()
    url.pathname = canonicalJoin
    return NextResponse.redirect(url, { status: 308, headers })
  }

  // CORS for API routes
  if (isApiRoute) {
    const allowedOrigin = process.env.NODE_ENV === 'production'
      ? (process.env.NEXT_PUBLIC_DOMAIN || 'https://cribble.dev')
      : 'http://localhost:3000'
    headers.set('Access-Control-Allow-Origin', allowedOrigin)
    headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH, OPTIONS')
    headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-cron-secret')
    headers.set('Access-Control-Max-Age', '86400')
  }

  const locked = isSiteLocked()
  // Presence-only check — sessionAuth validates the token on every data
  // route; here it just decides whether lock-time /shop is yours to see.
  const hasSession = request.cookies.has('cribble_session')

  // Signed-in visitors skip the marketing hero — land on their profile.
  if (pathname === '/' && hasSession) {
    const url = request.nextUrl.clone()
    url.pathname = '/profile'
    return NextResponse.redirect(url, { status: 307, headers })
  }

  const allowedDuringLock = isAllowedDuringLock(pathname, hasSession)

  if (locked && !allowedDuringLock) {
    if (isApiRoute) {
      return new NextResponse('Not found', { status: 404, headers })
    }

    // Locked sectors render a void screen in place — the URL is preserved
    // so the visitor knows where they are, and refreshing after launch
    // (or after signing in) lands on the real page. Sectors that a session
    // would open get the sign-in wall; everything else is under works.
    const url = request.nextUrl.clone()
    url.pathname = isAllowedDuringLock(pathname, true) ? '/restricted' : '/maintenance'
    return NextResponse.rewrite(url, { headers })
  }

  // Handle preflight requests
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers })
  }

  // Pass-through: NextResponse.next() adds x-middleware-next: 1 on its own
  // header copy only; `headers` stays clean for every branch above.
  return NextResponse.next({ headers })
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon assets / manifest / robots / sitemap
     */
    '/((?!_next/static|_next/image|favicon.ico|favicon.png|site.webmanifest|robots.txt|sitemap.xml).*)',
  ],
} 