import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { headers } from 'next/headers'
import { ImageResponse } from 'next/og'
import { avatarSources } from '@/components/wrapped/avatarSources'
import { unfurlFacts, type UnfurlFacts } from '@/components/wrapped/unfurlFacts'
import { buildField, ringSvg, type FieldDay } from '@/components/wrapped/fieldLayout'
import { isWrapData, wrapApiPath, WRAP_USERNAME_RE } from '@/components/wrapped/loadWrap'
import { resolveShareOrigin } from '@/lib/appUrl'
import { devFixture, parseFixtureId } from '@/lib/wrapped/fixture'
import type { WrapData } from '@/lib/wrapped/types'

// The unfurl for /wrapped/2026/[username]: the ring from the story's opening,
// with the numbers that sum it up.
//
// It asks the public API, so privacy is decided in one place. A 404, a
// private account, a timeout or a missing env all end in the generic card,
// which carries no name and no numbers.

export const alt = 'A 2026 wrap on Cribble, the AI usage leaderboard.'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'
export const dynamic = 'force-dynamic'

const UNFURLED_CACHE_CONTROL = 'public, s-maxage=300, stale-while-revalidate=600'

const GROUND = 'rgb(13, 12, 12)'
const RAISED = 'rgb(32, 31, 30)'
const INK = 'rgb(246, 245, 243)'
const INK_2 = 'rgb(178, 174, 170)'
const INK_3 = 'rgb(141, 137, 132)'
const RING_INK = { active: 'rgb(255,106,26)', busiest: 'rgb(246,245,243)', quiet: 'rgb(82,79,76)' }

const RING = 534
const RING_LEFT = 44
const WRAP_TIMEOUT_MS = 6_000
const AVATAR_TIMEOUT_MS = 4_000
/** What Satori can decode. */
const AVATAR_TYPES = ['image/png', 'image/jpeg', 'image/gif']

// Borrowed from the root and /join cards. In production these reads need
// '/wrapped/**' in next.config.mjs outputFileTracingIncludes; without it the
// card still renders, in the default face.
const APP_DIR = path.join(process.cwd(), 'src/app')
const JOIN_DIR = path.join(APP_DIR, 'join/[code]')

async function loadOptional(filePath: string): Promise<Buffer | null> {
  try {
    return await readFile(filePath)
  } catch {
    return null
  }
}

async function apiOrigin(): Promise<string> {
  if (process.env.NODE_ENV === 'development') {
    return `http://${(await headers()).get('host') ?? 'localhost:3000'}`
  }
  return resolveShareOrigin()
}

async function fetchWrap(origin: string, rawUsername: string): Promise<WrapData | null> {
  const username = decodeURIComponent(rawUsername)
  if (!WRAP_USERNAME_RE.test(username)) return null
  // Development only: /wrapped/2026/fixture-heavy/opengraph-image
  const fixture = parseFixtureId(username.replace(/^fixture-/, ''))
  const sample = fixture && devFixture(fixture)
  if (sample) return sample.empty ? null : sample

  const response = await fetch(`${origin}${wrapApiPath({ kind: 'public', username })}`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(WRAP_TIMEOUT_MS)
  })
  if (!response.ok) return null
  const body: unknown = await response.json()
  return isWrapData(body) && !body.empty ? body : null
}

async function fetchAvatar(origin: string, url: string | null): Promise<string | null> {
  for (const source of avatarSources(url)) {
    try {
      const response = await fetch(`${origin}${source}`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(AVATAR_TIMEOUT_MS)
      })
      const type = response.headers.get('content-type')?.split(';')[0] ?? ''
      if (!response.ok || !AVATAR_TYPES.includes(type)) continue
      const bytes = Buffer.from(await response.arrayBuffer())
      return `data:${type};base64,${bytes.toString('base64')}`
    } catch {
      // Try the next one, then the monogram.
    }
  }
  return null
}

interface Unfurl {
  username: string
  avatar: string | null
  facts: UnfurlFacts
  days: FieldDay[]
}

async function loadUnfurl(username: string): Promise<Unfurl | null> {
  try {
    const origin = await apiOrigin()
    const data = await fetchWrap(origin, username)
    if (!data) return null
    return {
      username: data.user.username,
      avatar: await fetchAvatar(origin, data.user.avatarUrl),
      facts: unfurlFacts(data),
      days: buildField(data)
    }
  } catch {
    return null
  }
}

/** An even ring of quiet marks: the shape of a wrap, with nobody's days. */
const BLANK_DAYS: FieldDay[] = Array.from({ length: 168 }, (_, i) => ({
  date: String(i),
  time: 0,
  tokens: 0,
  energy: 0.14,
  active: true,
  busiest: false
}))

export default async function WrapUnfurl({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params
  const [unfurl, sans, serif, mark] = await Promise.all([
    loadUnfurl(username),
    loadOptional(path.join(JOIN_DIR, 'ibm-plex-mono-500.ttf')),
    loadOptional(path.join(APP_DIR, 'instrument-serif-regular.ttf')),
    loadOptional(path.join(JOIN_DIR, 'cribble-mark.png'))
  ])
  const fonts = [
    ...(sans ? [{ name: 'Mono', data: sans, weight: 500 as const, style: 'normal' as const }] : []),
    ...(serif ? [{ name: 'Serif', data: serif, weight: 400 as const, style: 'normal' as const }] : [])
  ]
  const mono = sans ? { fontFamily: 'Mono' } : {}
  const display = serif ? { fontFamily: 'Serif' } : mono

  const markSrc = mark && `data:image/png;base64,${mark.toString('base64')}`
  const ring = ringSvg(unfurl?.days ?? BLANK_DAYS, RING, RING_INK)
  const figure = unfurl?.facts.figure ?? '2026'

  return new ImageResponse(
    (
      <div
        style={{
          width: size.width,
          height: size.height,
          display: 'flex',
          position: 'relative',
          backgroundColor: GROUND,
          color: INK,
          ...mono
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- Satori */}
        <img
          src={ring}
          alt=""
          width={RING}
          height={RING}
          style={{ position: 'absolute', left: RING_LEFT, top: (size.height - RING) / 2 }}
        />
        <div
          style={{
            position: 'absolute',
            left: RING_LEFT,
            top: 0,
            width: RING,
            height: size.height,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center'
          }}
        >
          <div
            style={{
              display: 'flex',
              fontSize: Math.min(88, 380 / figure.length),
              lineHeight: 1,
              letterSpacing: -3
            }}
          >
            {figure}
          </div>
          {unfurl && (
            <div style={{ display: 'flex', marginTop: 12, fontSize: 22, color: INK_2 }}>
              {unfurl.facts.figureLabel}
            </div>
          )}
        </div>

        <div
          style={{
            position: 'absolute',
            left: RING_LEFT + RING + 52,
            top: 52,
            right: 52,
            bottom: 52,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center' }}>
            {unfurl ? (
              <Owner username={unfurl.username} avatar={unfurl.avatar} />
            ) : (
              <div style={{ display: 'flex', fontSize: 26 }}>Wrapped</div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', fontSize: 84, lineHeight: 0.98, letterSpacing: -1, ...display }}>
              {unfurl ? unfurl.facts.headline : 'Your 2026 with AI, day by day'}
            </div>
            {unfurl && (
              <div style={{ display: 'flex', marginTop: 34 }}>
                {unfurl.facts.rows.map((row) => (
                  <div key={row.label} style={{ display: 'flex', flexDirection: 'column', marginRight: 34 }}>
                    <div style={{ display: 'flex', fontSize: 30 }}>{row.value}</div>
                    <div style={{ display: 'flex', marginTop: 4, fontSize: 17, color: INK_2 }}>{row.label}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', fontSize: 20, color: INK_3 }}>
            {markSrc && (
              // eslint-disable-next-line @next/next/no-img-element -- Satori
              <img src={markSrc} alt="" width={32} height={32} style={{ marginRight: 12 }} />
            )}
            {unfurl?.facts.since ? `Cribble 2026, ${unfurl.facts.since}` : 'Cribble 2026'}
          </div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: fonts.length > 0 ? fonts : undefined,
      headers: {
        'Cache-Control': UNFURLED_CACHE_CONTROL
      }
    }
  )
}

function Owner({ username, avatar }: { username: string; avatar: string | null }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center' }}>
      {avatar ? (
        // eslint-disable-next-line @next/next/no-img-element -- Satori
        <img src={avatar} alt="" width={56} height={56} style={{ borderRadius: 28 }} />
      ) : (
        <div
          style={{
            width: 56,
            height: 56,
            borderRadius: 28,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: RAISED,
            fontSize: 26
          }}
        >
          {username[0]?.toUpperCase()}
        </div>
      )}
      <div style={{ display: 'flex', marginLeft: 16, fontSize: username.length > 20 ? 20 : 26 }}>
        {`@${username}`}
      </div>
    </div>
  )
}
