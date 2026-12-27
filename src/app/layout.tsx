import type { Metadata, Viewport } from 'next'
import { IBM_Plex_Mono, Instrument_Serif, Inter, Noto_Sans_JP, Press_Start_2P, Space_Grotesk, Zen_Kaku_Gothic_New } from 'next/font/google'
import Script from 'next/script'
import { Analytics } from '@vercel/analytics/react'
import { VisitorPulse } from '@/components/analytics/VisitorPulse'
import { ThemeProvider } from '@/components/ThemeProvider'
import { NAV_BOOT_SCRIPT } from '@/components/nav/navBoot'
import { resolveShareOrigin } from '@/lib/appUrl'
import {
  GOATCOUNTER_SCRIPT_SRC,
  goatcounterEndpoint
} from '@/lib/goatcounterPublic'
import { JsonLd } from '@/lib/seo'
import './globals.css'

const shareOrigin = resolveShareOrigin()

// The body face. The variable lets the nav shell return to it inside the app
// shell, which sets everything in mono.
const inter = Inter({ subsets: ['latin'], variable: '--font-inter' })

// Editorial display serif — hero tagline and its "worldwide" line.
// Single weight; the italic is the whole point.
const instrumentSerif = Instrument_Serif({
  weight: '400',
  style: ['normal', 'italic'],
  subsets: ['latin'],
  variable: '--font-serif-display',
  display: 'swap',
  // Only styles landing/login/welcome/privacy/error heroes — skip the
  // eager preload on every app page; it still loads on use.
  preload: false,
})

// Fallback behind the shop's Japanese face below; loaded on demand,
// never preloaded.
const notoJapanese = Noto_Sans_JP({ 
  subsets: ['latin'],
  variable: '--font-japanese',
  display: 'swap',
  preload: false,
})

// Shop-floor Japanese face — the katakana kickers and ticker interleaves
// on /shop (ショップ, 特集, 神話級 …). The latin subset is what next/font
// hosts, and the Japanese glyphs still arrive via unicode-range on use.
// Never preloaded; only the storefront asks for it.
const zenKaku = Zen_Kaku_Gothic_New({
  weight: ['400', '500'],
  subsets: ['latin'],
  variable: '--font-jp',
  display: 'swap',
  preload: false,
})

// Retro pixel font for arcade-style stat readouts
const pressStart = Press_Start_2P({
  weight: '400',
  subsets: ['latin'],
  variable: '--font-pixel',
  display: 'swap',
})

// Geometric display sans for competitive surfaces (leaderboard names,
// headers, big numerals) — sharper than mono, still space-age.
const spaceGrotesk = Space_Grotesk({
  weight: ['300', '400', '500', '600', '700'],
  subsets: ['latin'],
  variable: '--font-display',
  display: 'swap',
})

// Instrument data mono — dashboard microlabels, dotted leaders, and
// annotation readouts (sharper than the system mono stack).
const plexMono = IBM_Plex_Mono({
  weight: ['400', '500', '600'],
  subsets: ['latin'],
  variable: '--font-data',
  display: 'swap',
})

// Mobile browser chrome: tint the URL bar / status area to match the
// deep-space backdrop instead of default white, and let the page extend
// into the safe areas on notched phones.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#05060a' },
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
  ],
}

export const metadata: Metadata = {
  // Canonical share origin so relative OG/twitter image URLs (e.g. the
  // /join/[code] invite card) resolve to absolute https://cribble.dev links.
  metadataBase: new URL(shareOrigin),
  title: {
    default: 'Cribble — AI Usage Leaderboard for Developers',
    template: '%s · Cribble'
  },
  // <= 160 chars so SERPs and unfurls never truncate it mid-sentence.
  description:
    'The AI usage leaderboard for developers. One quiet extension tracks ' +
    'your real usage across Cursor, ChatGPT, Claude and 47 AI sites, and ' +
    'ranks you worldwide.',
  // No root-level canonical: alternates cascade to every nested page, so
  // each public page declares its own canonical instead.
  //
  // No explicit og/twitter images: the file-based src/app/opengraph-image.tsx
  // card cascades to every route without a closer one.
  openGraph: {
    siteName: 'Cribble',
    type: 'website',
    url: '/'
  },
  twitter: {
    card: 'summary_large_image',
    site: '@cribble_ai'
  },
  icons: {
    icon: [
      {
        url: '/favicon.ico',
        sizes: 'any',
      },
      {
        url: '/favicon.png',
        type: 'image/png',
        sizes: '256x256',
      },
    ],
    apple: '/apple-icon.png',
    shortcut: '/favicon.ico',
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${inter.className} ${inter.variable} ${instrumentSerif.variable} ${notoJapanese.variable} ${zenKaku.variable} ${pressStart.variable} ${spaceGrotesk.variable} ${plexMono.variable}`}>
        {/* Seeds nav position/expansion attributes on <html> before first
            paint so the app shell inset renders correctly with no flash. */}
        <script dangerouslySetInnerHTML={{ __html: NAV_BOOT_SCRIPT }} />
        {/* Sitewide schema.org identity — page-specific JSON-LD
            (ProfilePage, ItemList) renders in the page components. */}
        <JsonLd
          data={{
            '@context': 'https://schema.org',
            '@type': 'Organization',
            name: 'Cribble',
            url: shareOrigin,
            logo: `${shareOrigin}/brand/cribble-mark.png`
          }}
        />
        <JsonLd
          data={{
            '@context': 'https://schema.org',
            '@type': 'WebSite',
            name: 'Cribble',
            url: shareOrigin
          }}
        />
        <ThemeProvider>
          {children}
          <Analytics />
          <VisitorPulse />
          <Script
            src={GOATCOUNTER_SCRIPT_SRC}
            data-goatcounter={goatcounterEndpoint()}
            strategy="afterInteractive"
          />
        </ThemeProvider>
      </body>
    </html>
  )
}