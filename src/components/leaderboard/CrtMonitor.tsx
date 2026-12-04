'use client'

// The CRT monitor — a physical two-phosphor tube idling like an arcade
// cabinet. It is feed-agnostic: it endlessly replays whatever dossiers it
// is handed (CrtDossier, see crtDossier.ts) and knows nothing about
// scores, tokens or dollars. GLOBAL tunes it to the top pilots
// (CrtAttract), THE BURN tunes it to the top burners (CrtBurn); flipping
// `feedId` re-tunes the set with a channel-switch glitch.
//
// Everything on it is diegetic — the bezel LED is the live poll, static
// noise is loading, the channel-switch glitch is the player transition,
// the hex strip is the rotation position, the footer ruler sweeps the
// current cycle, and PRESS START hands the dossier's key back to the feed.
//
// Palette: white phosphor (--crt-w) carries the dossier structure — frame,
// halftone portrait, labels, data bars — while the live phosphor
// (--crt-p / --crt-hi; amber by default, ember on the burn board) is
// reserved for what's live or interactive: rank stamp, hero figure, bar
// fill, the status lamp, the channel readout, PRESS START.
//
// Division of labor: GSAP (useGSAP) owns the sequenced master timeline
// (glitch-in → type → dither → count-up → hold → glitch-out); anime.js v4
// owns the continuous ambient texture (phosphor flicker, scanline roll,
// cursor blink, bezel LED pulse).

import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import { animate, createTimer } from 'animejs'
import dynamic from 'next/dynamic'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BAR_CELLS,
  barString,
  pad,
  sparkline,
  type CrtChrome,
  type CrtDossier,
  type CrtTheme
} from '@/components/leaderboard/crtDossier'
import {
  glyphFor,
  identiconGrid,
  imageGrid,
  type PixelGrid
} from '@/components/leaderboard/pixelAvatar'
import type { SlopStatus } from '@/components/leaderboard/SlopChannel'
import { useSfx } from '@/components/sfx/SfxProvider'
import { isXAvatarUrl, xAvatarRefreshUrl } from '@/lib/avatarRefresh'
import { isGeckoEngine } from '@/lib/browserEngine'
import { prefersReducedMotion } from '@/lib/motion'

gsap.registerPlugin(useGSAP)

// Lazy: the CH 92 player (archive.org cartoon playlist driver) only
// downloads when someone actually flips to CH 92 — it never rides the
// leaderboard's initial bundle. ssr:false because an autoplaying
// <video> is meaningless markup on the server.
const SlopChannel = dynamic(
  () => import('@/components/leaderboard/SlopChannel'),
  { ssr: false }
)

const SLOP_CHANNEL_LABEL = 'CH 92 SLOPTOONS'
// Footer ruler: 9 numbered majors 16px apart. The sweep caret travels the
// full 128px span over one attract cycle (see the GSAP timeline); the CSS
// tick track is one pixel wider so the last major tick paints.
const RULER_MAJORS = 9
const RULER_SPAN_PX = (RULER_MAJORS - 1) * 16
// Chrome hex strip cell geometry (pointy-top hexes, SVG user units).
const HEX_W = 10
const HEX_H = 12
const HEX_GAP = 3

/** anime.js timers and animations share this playback surface. */
type Ambient = {
  pause: () => unknown
  resume: () => unknown
  revert: () => unknown
}

type Cycle = { d: CrtDossier; index: number; grid: PixelGrid | null }

/** What the tube is tuned to: the attract rotation or the pirate feed. */
type ChannelMode = 'attract' | 'slop'

type GridLine = { ch: string; a: number }[]

export function reducedNow(): boolean {
  return (
    prefersReducedMotion() ||
    document.documentElement.dataset.motion === 'reduced'
  )
}

/** OS media query + Cribble's in-app data-motion kill switch, live. */
function useReducedMotionLive(): boolean {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    const compute = () => setReduced(reducedNow())
    compute()
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    mq.addEventListener('change', compute)
    const mo = new MutationObserver(compute)
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-motion']
    })
    return () => {
      mq.removeEventListener('change', compute)
      mo.disconnect()
    }
  }, [])
  return reduced
}

function gridToLines(grid: PixelGrid): GridLine[] {
  const lines: GridLine[] = []
  for (let r = 0; r < grid.rows; r++) {
    const line: GridLine = []
    for (let c = 0; c < grid.cols; c++) {
      const lum = grid.lum[r * grid.cols + c]
      line.push({ ch: glyphFor(lum), a: Math.round((0.45 + lum * 0.55) * 100) / 100 })
    }
    lines.push(line)
  }
  return lines
}

/** Grid cache key: the same user wears different portraits on different
 *  feeds (X avatar on GLOBAL, Cursor avatar on CURSOR), so the cache is
 *  keyed by the portrait source, not the user. */
function gridKey(d: CrtDossier): string {
  return `${d.avatar.url ?? ''}|${d.avatar.handle}`
}

function hexPoints(x: number): string {
  const w = HEX_W
  const h = HEX_H
  return [
    [x + w / 2, 0.5],
    [x + w - 0.5, h / 4],
    [x + w - 0.5, (3 * h) / 4],
    [x + w / 2, h - 0.5],
    [x + 0.5, (3 * h) / 4],
    [x + 0.5, h / 4]
  ]
    .map(([px, py]) => `${px},${py}`)
    .join(' ')
}

/** Rotation position indicator in the screen chrome: one hex per dossier
 *  in the rotation — lit in the live phosphor for the one on screen,
 *  dim-filled for the ones already shown this pass, outlined for the ones
 *  still to come. `active` -1 = nothing tuned yet. */
function HexStrip({ count, active }: { count: number; active: number }) {
  const width = count * (HEX_W + HEX_GAP) - HEX_GAP
  return (
    <svg
      className="crt-hexes"
      width={width}
      height={HEX_H}
      viewBox={`0 0 ${width} ${HEX_H}`}
      aria-hidden
    >
      {Array.from({ length: count }, (_, i) => (
        <polygon
          key={i}
          points={hexPoints(i * (HEX_W + HEX_GAP))}
          data-state={i === active ? 'on' : i < active ? 'seen' : 'off'}
        />
      ))}
    </svg>
  )
}

/** Footer measuring scale with the cycle sweep caret. Pure dossier
 *  furniture except the caret, which the master timeline drives from 0 to
 *  RULER_SPAN_PX across one dossier's full cycle — a diegetic countdown to
 *  the next channel switch. */
function Ruler() {
  return (
    <span className="crt-ruler" aria-hidden>
      <span className="crt-ruler-ticks" />
      <span className="crt-sweep" />
      <span className="crt-ruler-nums">
        {Array.from({ length: RULER_MAJORS }, (_, i) => (
          <span key={i}>{i}</span>
        ))}
      </span>
    </span>
  )
}

/* ================= screen content ================= */

type StageProps = {
  d: CrtDossier
  index: number
  total: number
  lines: GridLine[] | null
  /** true = GSAP drives entrances/typing; false = fully static render. */
  live: boolean
  stageRef?: React.RefObject<HTMLDivElement>
  scoreRef?: React.RefObject<HTMLSpanElement>
  barRef?: React.RefObject<HTMLSpanElement>
  pctRef?: React.RefObject<HTMLSpanElement>
}

// Memoized: the ~540-span avatar grid must not re-render on the page's 15s
// poll — every prop here is referentially stable across polls (cycle only
// changes at player transitions).
const Stage = memo(function Stage({
  d,
  index,
  total,
  lines,
  live,
  stageRef,
  scoreRef,
  barRef,
  pctRef
}: StageProps) {
  const typed = (text: string, className?: string, hold = false) =>
    live ? (
      <span
        className={`${hold ? 'crt-type-hold' : 'crt-type'}${className ? ` ${className}` : ''}`}
        data-text={text}
      />
    ) : (
      <span className={className}>{text}</span>
    )

  const frac = d.bar.frac

  return (
    <div ref={stageRef} className="crt-stage" aria-hidden={live || undefined}>
      {/* Dossier header: the name is the wordmark, the knee rule runs out
          to the roster position — the ID-card lockup. */}
      <div className="crt-head">
        <span className="crt-mark" data-top={d.rank === 1 || undefined} aria-hidden />
        <div className="crt-name">{d.name}</div>
        <span className="crt-knee" aria-hidden />
        <span className="crt-idx">{typed(`${d.roster} ${pad(index + 1)}/${pad(total)}`)}</span>
      </div>
      <div className="crt-body">
        <div className="crt-card">
          <div className="crt-av" aria-hidden>
            {lines ? (
              lines.map((line, r) => (
                <div key={r} className="crt-av-row">
                  {line.map((cell, c) =>
                    cell.ch === ' ' ? (
                      <span key={c}> </span>
                    ) : (
                      <span
                        key={c}
                        className="crt-av-cell"
                        style={{ color: `rgb(var(--crt-w) / ${cell.a})` }}
                      >
                        {cell.ch}
                      </span>
                    )
                  )}
                </div>
              ))
            ) : d.avatar.url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={d.avatar.url} alt="" className="crt-av-img" />
            ) : null}
          </div>
          <div className="crt-data">
            <div className="crt-tags">
              <span className="crt-tag">{`RANK #${pad(d.rank, 2)}`}</span>
              {typed(`@${d.handle}`, 'crt-user')}
              <span className="crt-status" data-on={d.status.on}>
                <span className="crt-status-t">{d.status.label}</span>
              </span>
            </div>
            <div className="crt-grid">
              <div className="crt-bars">
                {d.bars.map((bar, i) => (
                  <div key={i} className="crt-bar">
                    <span className="crt-bar-k">{`${bar.k}:`}</span>
                    {typed(bar.v)}
                  </div>
                ))}
              </div>
              <div className="crt-codes">
                {d.codes.map((code, i) => (
                  <div key={i} className="crt-code">
                    <span className="crt-code-k">{`${code.k}:`}</span>
                    {typed(code.v)}
                  </div>
                ))}
              </div>
            </div>
            <div className="crt-scorewrap">
              <span className="crt-label">{d.figure.label}</span>
              <span ref={scoreRef} className="crt-score">
                {live ? d.figure.format(0) : d.figure.format(d.figure.value)}
              </span>
            </div>
            <div className="crt-barline">
              <span className="crt-label">{d.bar.label}</span>
              <span className="crt-bracket">[</span>
              <span ref={barRef} className="crt-barcells">
                {live ? '·'.repeat(BAR_CELLS) : barString(frac)}
              </span>
              <span className="crt-bracket">]</span>
              <span ref={pctRef} className="crt-pct">
                {live ? '  0%' : `${String(Math.round(frac * 100)).padStart(3, ' ')}%`}
              </span>
            </div>
            <div className="crt-sparkline">
              <span className="crt-label">&gt;SIG</span>
              {typed(sparkline(d.seed), undefined, true)}
            </div>
          </div>
        </div>
      </div>
      <div className="crt-foot">
        <div className="crt-hint">
          <span className="crt-cursor">▮</span>
          <span>{d.hint}</span>
        </div>
        <Ruler />
      </div>
    </div>
  )
})

/* ================= the monitor ================= */

type CrtMonitorProps = {
  /** The rotation (≤10 dossiers), already ranked by the feed. */
  dossiers: CrtDossier[]
  /** Full roster size for the `001/387` header index. */
  total: number
  loading: boolean
  /** True while a modal covers the arena — hard-pauses GSAP + anime
   *  (the page's .lb4-freeze only reaches CSS animations). */
  frozen: boolean
  /** Identity of the feed on the tube. Changing it re-tunes: the running
   *  cycle is killed under a static burst and the next data landing
   *  glitches in from rank 1. */
  feedId: string
  theme: CrtTheme
  chrome: CrtChrome
  /** PRESS START: the on-screen dossier's key. */
  onSelect: (key: number) => void
}

// Memoized: the arena page re-renders on every keystroke in the standings
// search and on score-flash state flips — none of which change these props.
// Only the 15s poll (fresh dossiers array) gets through.
export const CrtMonitor = memo(function CrtMonitor({
  dossiers,
  total,
  loading,
  frozen,
  feedId,
  theme,
  chrome,
  onSelect
}: CrtMonitorProps) {
  const reduced = useReducedMotionLive()
  const { play } = useSfx()
  const [cycle, setCycle] = useState<Cycle | null>(null)
  const [staticGrid, setStaticGrid] = useState<PixelGrid | null>(null)
  const [channelMode, setChannelMode] = useState<ChannelMode>('attract')
  const [slopStatus, setSlopStatus] = useState<SlopStatus>('connecting')
  // Autoplay policy: the feed always lands muted; the screen click is the
  // user gesture that turns sound on.
  const [slopMuted, setSlopMuted] = useState(true)

  const rootRef = useRef<HTMLElement>(null)
  const bezelRef = useRef<HTMLDivElement>(null)
  const tubeRef = useRef<HTMLDivElement>(null)
  const flickerRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const staticRef = useRef<HTMLDivElement>(null)
  const ledRef = useRef<HTMLSpanElement>(null)
  const scoreRef = useRef<HTMLSpanElement>(null)
  const barRef = useRef<HTMLSpanElement>(null)
  const pctRef = useRef<HTMLSpanElement>(null)

  const dossiersRef = useRef(dossiers)
  dossiersRef.current = dossiers
  // Timeline callbacks are created once per cycle inside useGSAP; the ref
  // keeps them on the latest play without widening the effect's deps.
  const playRef = useRef(play)
  playRef.current = play
  const cycleRef = useRef(cycle)
  cycleRef.current = cycle
  // The feed the tube is currently tuned to; the re-tune effect below
  // advances it, and in-flight grid resolves check it before landing.
  const feedRef = useRef(feedId)

  const disposedRef = useRef(false)
  const poweredRef = useRef(false)
  const mountedAtRef = useRef(0)
  const gridCache = useRef(new Map<string, PixelGrid | null>())

  const tlRef = useRef<gsap.core.Timeline | null>(null)
  const ambientRef = useRef<Ambient[]>([])
  const holdsRef = useRef({
    frozen: false,
    offscreen: false,
    hidden: false,
    slop: false
  })

  useEffect(() => {
    disposedRef.current = false
    mountedAtRef.current = performance.now()
    return () => {
      disposedRef.current = true
    }
  }, [])

  const resolveGrid = useCallback(async (d: CrtDossier) => {
    const cache = gridCache.current
    const key = gridKey(d)
    if (cache.has(key)) return cache.get(key) ?? null
    // A slow-but-successful load repairs the timed-out null entry —
    // the dossier's next rotation pass gets the real grid.
    const late = (grid: PixelGrid) => gridCache.current.set(key, grid)
    const { url, handle } = d.avatar
    let grid: PixelGrid | null = null
    if (url) {
      const first = await imageGrid(url, undefined, undefined, late)
      grid = first.grid
      if (!grid && first.dead) {
        // The stored URL rotted (owner changed their X picture since last
        // login). Try the live-by-handle refresh — unavatar serves CORS so
        // the canvas sample works — and land on the identicon rather than
        // the raw <img> fallback, which would paint the same dead URL.
        const refresh = isXAvatarUrl(url) ? xAvatarRefreshUrl(handle) : null
        const second = refresh
          ? await imageGrid(refresh, undefined, undefined, late)
          : null
        grid = second?.grid ?? identiconGrid(handle)
      }
    } else {
      grid = identiconGrid(handle)
    }
    cache.set(key, grid)
    return grid
  }, [])

  // ---- playback holds: frozen prop, offscreen, hidden tab, slop mode ----
  const syncPlayState = useCallback(() => {
    const h = holdsRef.current
    const paused = h.frozen || h.offscreen || h.hidden
    const tl = tlRef.current
    if (tl) {
      // The slop channel parks the attract rotation but NOT the ambient
      // layer — flicker, rollbar and LED are tube physics, and they keep
      // running over the video feed.
      if (paused || h.slop) tl.pause()
      else tl.resume()
    }
    // anime's engine already sleeps on document.hidden; frozen/offscreen
    // still need explicit pauses.
    ambientRef.current.forEach((a) => {
      if (paused) a.pause()
      else a.resume()
    })
    // The CSS loops (rollbar, static crawl, AWAITING blink) park with it.
    if (rootRef.current) rootRef.current.dataset.paused = String(paused)
  }, [])

  useEffect(() => {
    holdsRef.current.frozen = frozen
    syncPlayState()
  }, [frozen, syncPlayState])

  useEffect(() => {
    holdsRef.current.slop = channelMode === 'slop'
    syncPlayState()
    // Every tune-in starts from the same place: dead air until the room
    // connects, sound off until the viewer asks for it.
    if (channelMode === 'slop') {
      setSlopStatus('connecting')
      setSlopMuted(true)
    }
  }, [channelMode, syncPlayState])

  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const io = new IntersectionObserver(
      (entries) => {
        holdsRef.current.offscreen = !entries.some((e) => e.isIntersecting)
        syncPlayState()
      },
      { rootMargin: '40px 0px 40px 0px' }
    )
    io.observe(root)
    const onVis = () => {
      holdsRef.current.hidden = document.hidden
      syncPlayState()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      io.disconnect()
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [syncPlayState])

  // ---- one-shot static burst ----------------------------------------------
  // Static burst + the channel zap, outside the master timeline (which
  // parks while the slop channel is up, and is already dead across a
  // re-tune). clearProps hands opacity control back to the data-on
  // attribute rule once it fades.
  const burstStatic = useCallback(() => {
    playRef.current('channel')
    const staticL = staticRef.current
    if (staticL && !reducedNow()) {
      gsap.fromTo(
        staticL,
        { opacity: 0.85 },
        {
          opacity: 0,
          duration: 0.3,
          delay: 0.12,
          ease: 'power1.in',
          onComplete: () => {
            gsap.set(staticL, { clearProps: 'opacity' })
          }
        }
      )
    }
  }, [])

  // ---- attract rotation ------------------------------------------------
  const advance = useCallback(async () => {
    const list = dossiersRef.current
    if (list.length === 0) {
      setCycle(null)
      return
    }
    const current = cycleRef.current
    const nextIndex = current ? (current.index + 1) % list.length : 0
    const d = list[nextIndex]
    const feed = feedRef.current
    const grid = await resolveGrid(d)
    // A re-tune while the grid was loading owns the tube now; this
    // dossier belongs to the old feed.
    if (disposedRef.current || feedRef.current !== feed) return
    setCycle({ d, index: nextIndex, grid })
  }, [resolveGrid])

  // Re-tune: a new feed on the same tube. Kill the running cycle under a
  // static burst and drop to AWAITING; the first-cycle effect below then
  // glitches the new feed in from rank 1. Power-on does not replay — the
  // poweredRef / coldStart check in the master timeline handles that.
  useEffect(() => {
    if (feedRef.current === feedId) return
    feedRef.current = feedId
    tlRef.current?.kill()
    tlRef.current = null
    burstStatic()
    setCycle(null)
    setStaticGrid(null)
  }, [feedId, burstStatic])

  // First cycle once data lands (skipped entirely under reduced motion).
  useEffect(() => {
    if (reduced || cycle || dossiers.length === 0) return
    let stale = false
    void resolveGrid(dossiers[0]).then((grid) => {
      if (!stale && !disposedRef.current) setCycle({ d: dossiers[0], index: 0, grid })
    })
    return () => {
      stale = true
    }
  }, [reduced, cycle, dossiers, resolveGrid])

  // Prefetch the next two dossiers' grids during the current cycle.
  useEffect(() => {
    if (reduced || !cycle) return
    const list = dossiersRef.current
    for (let k = 1; k <= 2 && k < list.length; k++) {
      void resolveGrid(list[(cycle.index + k) % list.length])
    }
  }, [cycle, reduced, resolveGrid])

  // Reduced motion: static featured card for rank #1. feedId is a dep so
  // a re-tune re-resolves the portrait even when rank #1 keeps its key
  // (same user, different feed, possibly a different avatar).
  const featuredKey = dossiers.length > 0 ? dossiers[0].key : null
  useEffect(() => {
    if (!reduced || featuredKey === null) return
    const d = dossiersRef.current[0]
    if (!d) return
    let stale = false
    void resolveGrid(d).then((grid) => {
      if (!stale && !disposedRef.current) setStaticGrid(grid)
    })
    return () => {
      stale = true
    }
  }, [reduced, featuredKey, feedId, resolveGrid])

  // ---- anime ambient layer: flicker, roll, blink, LED --------------------
  useEffect(() => {
    if (reduced) return
    const root = rootRef.current
    if (!root) return
    const anims: Ambient[] = []
    const flickerEl = flickerRef.current
    // Not on Gecko: each opacity nudge re-rasterizes the whole tube there
    // instead of recompositing a layer, nine times a second.
    if (flickerEl && !isGeckoEngine()) {
      anims.push(
        createTimer({
          duration: 110,
          loop: true,
          onLoop: () => {
            flickerEl.style.opacity = (0.965 + Math.random() * 0.035).toFixed(3)
          }
        })
      )
    }
    if (ledRef.current) {
      anims.push(
        animate(ledRef.current, {
          opacity: [0.35, 1],
          duration: 1500,
          alternate: true,
          loop: true,
          ease: 'inOutSine'
        })
      )
    }
    anims.push(
      createTimer({
        duration: 530,
        loop: true,
        onLoop: () => {
          root
            .querySelectorAll('.crt-cursor')
            .forEach((el) => el.classList.toggle('crt-cur-off'))
        }
      })
    )
    ambientRef.current = anims
    syncPlayState()
    return () => {
      // revert (not cancel) strips the inline styles anime wrote: the
      // rollbar and LED stay mounted when reduced-motion flips on
      // mid-session, and cancel would freeze them mid-roll / mid-pulse
      // over the static featured card.
      anims.forEach((a) => a.revert())
      if (flickerEl) flickerEl.style.opacity = ''
      ambientRef.current = []
    }
  }, [reduced, syncPlayState])

  // ---- GSAP master attract timeline (one cycle per dossier) --------------
  useGSAP(
    () => {
      if (reduced || !cycle) return
      const stage = stageRef.current
      if (!stage) return
      const d = cycle.d
      const staticL = staticRef.current

      const tl = gsap.timeline({
        defaults: { ease: 'power2.out' },
        onComplete: () => {
          void advance()
        }
      })
      tlRef.current = tl

      // Pre-paint hides so nothing flashes before its beat.
      gsap.set(stage, { autoAlpha: 0 })
      const beats = stage.querySelectorAll(
        '.crt-name, .crt-tag, .crt-hint, .crt-av-cell, .crt-av-img'
      )
      if (beats.length > 0) gsap.set(beats, { autoAlpha: 0 })

      // One-time power-on: the monitor rises, then the tube snaps open
      // from a horizontal line like a real CRT warming up. Cold starts
      // only — after a slow fetch the bezel and AWAITING static have been
      // on screen for a while, and replaying the rise/snap would blink
      // out a monitor the player is already watching; the channel-switch
      // glitch below carries the handoff instead.
      if (!poweredRef.current) {
        poweredRef.current = true
        const coldStart = performance.now() - mountedAtRef.current < 500
        // Sound rides the rise/snap; on warm handoffs (no visuals) the
        // channel burst below carries the audio too. Must be added before
        // the visual tweens: addLabel('glitchIn', '>') resolves against
        // the most recently added child, and a trailing zero-duration
        // call would drag the label back to t=0.
        if (coldStart) {
          tl.call(() => playRef.current('powerOn'), undefined, 0)
        }
        if (coldStart && bezelRef.current) {
          tl.from(bezelRef.current, { autoAlpha: 0, y: 18, duration: 0.55, ease: 'power3.out' }, 0)
        }
        if (coldStart && tubeRef.current) {
          tl.fromTo(
            tubeRef.current,
            { scaleY: 0.004, scaleX: 0.6, opacity: 0.2 },
            { scaleY: 1, scaleX: 1, opacity: 1, duration: 0.5, ease: 'power3.inOut' },
            0.35
          )
          tl.fromTo(
            tubeRef.current,
            { filter: 'brightness(2.4)' },
            // clearProps: a resting brightness(1) is a no-op that still
            // routes the whole tube through a filter surface.
            { filter: 'brightness(1)', duration: 0.55, ease: 'power2.out', clearProps: 'filter' },
            0.72
          )
        }
      }

      // Channel-switch glitch in: static burst, sliced clip reveal.
      tl.addLabel('glitchIn', '>')
      tl.call(() => playRef.current('channel'), undefined, 'glitchIn')
      if (staticL) {
        tl.set(staticL, { opacity: 0.55 }, 'glitchIn')
        tl.to(staticL, { opacity: 0, duration: 0.16, ease: 'power1.in' }, 'glitchIn+=0.08')
      }
      tl.set(
        stage,
        { clipPath: 'inset(46% 0% 46% 0%)', x: -9, autoAlpha: 1 },
        'glitchIn+=0.06'
      )
      tl.to(
        stage,
        {
          keyframes: [
            { clipPath: 'inset(24% 0% 36% 0%)', x: 7, duration: 0.05 },
            { clipPath: 'inset(5% 0% 14% 0%)', x: -4, duration: 0.05 },
            { clipPath: 'inset(0% 0% 0% 0%)', x: 0, duration: 0.08 }
          ],
          ease: 'none'
        },
        'glitchIn+=0.07'
      )
      if (flickerRef.current) {
        tl.fromTo(
          flickerRef.current,
          { y: -5 },
          { y: 0, duration: 0.2, ease: 'power2.out', immediateRender: false },
          'glitchIn+=0.07'
        )
      }

      // Terminal readouts type in.
      tl.addLabel('type', 'glitchIn+=0.28')
      const typedEls = gsap.utils.toArray<HTMLElement>('.crt-type', stage)
      let at = 0
      for (const el of typedEls) {
        const text = el.dataset.text ?? ''
        el.textContent = ''
        const proxy = { n: 0 }
        const dur = Math.min(0.55, 0.24 + text.length * 0.012)
        tl.to(
          proxy,
          {
            n: text.length,
            duration: dur,
            ease: 'none',
            onUpdate: () => {
              el.textContent = text.slice(0, Math.round(proxy.n))
            }
          },
          `type+=${at.toFixed(3)}`
        )
        at += dur * 0.55
      }
      tl.to('.crt-name', { autoAlpha: 1, duration: 0.4, ease: 'steps(5)' }, 'type+=0.08')
      // The data bars wipe open from their left rule while their values
      // type; the rank badge stamps down onto the card a beat later.
      tl.from(
        '.crt-bar',
        { scaleX: 0, duration: 0.28, stagger: 0.1, ease: 'power2.out' },
        'type+=0.1'
      )
      tl.fromTo(
        '.crt-tag',
        { autoAlpha: 0, scale: 1.6 },
        { autoAlpha: 1, scale: 1, duration: 0.2, ease: 'steps(4)' },
        'type+=0.34'
      )

      // Avatar dithers in cell by cell.
      tl.addLabel('dither', 'type+=0.24')
      const cells = gsap.utils.toArray<HTMLElement>('.crt-av-cell', stage)
      if (cells.length > 0) {
        tl.to(
          cells,
          { autoAlpha: 1, duration: 0.02, stagger: { amount: 0.8, from: 'random' } },
          'dither'
        )
      }
      const fallbackImg = stage.querySelector('.crt-av-img')
      if (fallbackImg) {
        tl.to(fallbackImg, { autoAlpha: 1, duration: 0.55, ease: 'steps(7)' }, 'dither')
      }

      // The hero figure counts up in phosphor digits while the block bar
      // fills toward the dossier's fraction of the leader.
      tl.addLabel('count', 'dither+=0.35')
      const scoreEl = scoreRef.current
      const barEl = barRef.current
      const pctEl = pctRef.current
      const value = d.figure.value
      const format = d.figure.format
      const frac = d.bar.frac
      if (scoreEl) {
        const proxy = { val: 0 }
        tl.to(
          proxy,
          {
            val: value,
            duration: 1.1,
            ease: 'power2.out',
            snap: { val: 1 },
            onUpdate: () => {
              scoreEl.textContent = format(Math.round(proxy.val))
              const p = value > 0 ? proxy.val / value : 1
              if (barEl) barEl.textContent = barString(frac * p)
              if (pctEl) {
                pctEl.textContent = `${String(Math.round(frac * p * 100)).padStart(3, ' ')}%`
              }
            }
          },
          'count'
        )
        tl.fromTo(
          scoreEl,
          { scale: 1 },
          {
            scale: 1.07,
            duration: 0.12,
            yoyo: true,
            repeat: 1,
            ease: 'power1.inOut',
            immediateRender: false
          },
          'count+=1.02'
        )
      }

      // Hold: telemetry strip types in, PRESS START flickers on.
      tl.addLabel('hold', 'count+=1.3')
      const holdEls = gsap.utils.toArray<HTMLElement>('.crt-type-hold', stage)
      for (const el of holdEls) {
        const text = el.dataset.text ?? ''
        el.textContent = ''
        const proxy = { n: 0 }
        tl.to(
          proxy,
          {
            n: text.length,
            duration: 0.5,
            ease: 'none',
            onUpdate: () => {
              el.textContent = text.slice(0, Math.round(proxy.n))
            }
          },
          'hold'
        )
      }
      tl.to('.crt-hint', { autoAlpha: 1, duration: 0.3, ease: 'steps(3)' }, 'hold+=0.1')

      // Channel-switch glitch out into static.
      tl.addLabel('out', 'hold+=2.1')
      tl.to(
        stage,
        {
          keyframes: [
            { clipPath: 'inset(8% 0% 60% 0%)', x: 6, duration: 0.05 },
            { clipPath: 'inset(36% 0% 22% 0%)', x: -7, duration: 0.05 },
            { clipPath: 'inset(46% 0% 46% 0%)', x: 4, duration: 0.05 }
          ],
          ease: 'none'
        },
        'out'
      )
      tl.to(stage, { autoAlpha: 0, duration: 0.05 }, '>')
      if (staticL) tl.to(staticL, { opacity: 0.55, duration: 0.08 }, 'out+=0.1')

      // Cycle sweep: the ruler caret crosses its span from the moment the
      // channel locks to the moment it drops — added last so the timeline's
      // duration is final. Anything that pauses the timeline parks it too.
      const sweep = stage.querySelector('.crt-sweep')
      if (sweep) {
        const lock = tl.labels.glitchIn ?? 0
        tl.fromTo(
          sweep,
          { x: 0 },
          { x: RULER_SPAN_PX, duration: Math.max(0.1, tl.duration() - lock), ease: 'none' },
          lock
        )
      }

      const h = holdsRef.current
      if (h.frozen || h.offscreen || h.hidden || h.slop) tl.pause()

      return () => {
        if (tlRef.current === tl) tlRef.current = null
      }
    },
    // revertOnUpdate keeps the context from accumulating one finished
    // timeline per 6s cycle across a long idle session; reverting touches
    // only the previous (already unmounted) stage's nodes.
    { dependencies: [cycle, reduced], scope: rootRef, revertOnUpdate: true }
  )

  // ---- render -----------------------------------------------------------
  const lines = useMemo(
    () => (cycle?.grid ? gridToLines(cycle.grid) : null),
    [cycle]
  )
  const staticLines = useMemo(
    () => (staticGrid ? gridToLines(staticGrid) : null),
    [staticGrid]
  )

  const featured = reduced ? (dossiers[0] ?? null) : null
  const activeDossier = reduced ? featured : (cycle?.d ?? null)
  const awaiting = !activeDossier
  const channel = reduced
    ? 'CH 01'
    : cycle
      ? `CH ${pad(cycle.index + 1, 2)}`
      : 'CH --'

  // Channel flip: static burst + the channel zap, then swap what the tube
  // is tuned to.
  const flipChannel = useCallback(() => {
    burstStatic()
    setChannelMode((mode) => (mode === 'attract' ? 'slop' : 'attract'))
  }, [burstStatic])

  const handleScreenClick = () => {
    switch (channelMode) {
      case 'attract': {
        if (!activeDossier) return
        play('pressStart')
        onSelect(activeDossier.key)
        return
      }
      case 'slop': {
        // The tap is the autoplay-policy gesture: first click unmutes.
        play(slopMuted ? 'toggleOn' : 'toggleOff')
        setSlopMuted((m) => !m)
        return
      }
      default: {
        const exhaustive: never = channelMode
        throw new Error(`Unhandled channel mode: ${String(exhaustive)}`)
      }
    }
  }

  const slop = channelMode === 'slop'
  // In slop mode the noise sheet doubles as dead air: on while tuning or
  // when the feed drops, off once the room delivers tracks.
  const staticOn = slop ? slopStatus !== 'live' : awaiting

  return (
    <section
      ref={rootRef}
      className="crt-root"
      data-theme={theme}
      data-reduced={reduced || undefined}
      data-channel={channelMode}
      aria-label={slop ? 'Sloptoons — pirate broadcast' : chrome.aria}
    >
      <div ref={bezelRef} className="crt-bezel">
        <div className="crt-screenwrap">
          <div ref={tubeRef} className="crt-tube">
            <button
              type="button"
              className="crt-screen"
              // The delegated app-wide listener would layer the default
              // tap on pointerdown; the click handler owns the audio here.
              data-sfx="off"
              onClick={handleScreenClick}
              disabled={!slop && awaiting}
              aria-label={
                slop
                  ? slopMuted
                    ? 'Sloptoons — press to enable sound'
                    : 'Sloptoons — press to mute'
                  : activeDossier
                    ? activeDossier.aria
                    : 'Awaiting signal'
              }
            >
              {/* Bottom of the paint stack: the feed sits under the
                  static sheet and every tube-physics overlay below. */}
              {slop ? (
                <SlopChannel muted={slopMuted} onStatus={setSlopStatus} />
              ) : null}
              <div
                ref={staticRef}
                className="crt-static"
                data-on={staticOn}
                aria-hidden
              />
              <div ref={flickerRef} className="crt-flicker">
                <div className="crt-chrome">
                  <span>{slop ? 'PIRATE//BROADCAST' : chrome.brand}</span>
                  <span className="crt-chrome-right">
                    {!slop && dossiers.length > 0 ? (
                      <HexStrip
                        count={dossiers.length}
                        active={reduced ? 0 : (cycle?.index ?? -1)}
                      />
                    ) : null}
                    {/* Not a <button>: it lives inside the screen button,
                        and interactive elements can't nest. The chin's CH
                        button is the fully accessible twin of this readout. */}
                    <span
                      role="button"
                      tabIndex={0}
                      className="crt-chrome-ch"
                      data-sfx="off"
                      aria-label={
                        slop
                          ? 'Change channel — back to attract mode'
                          : 'Change channel — Sloptoons'
                      }
                      onClick={(e) => {
                        e.stopPropagation()
                        flipChannel()
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          e.stopPropagation()
                          flipChannel()
                        }
                      }}
                    >
                      {slop ? SLOP_CHANNEL_LABEL : channel}
                    </span>
                  </span>
                </div>
                {slop ? (
                  slopStatus === 'live' ? (
                    <div className="crt-hint crt-slop-hint">
                      <span className="crt-cursor">▮</span>
                      <span>
                        {slopMuted
                          ? 'SOUND OFF ─ PRESS SCREEN'
                          : 'SOUND ON ─ PRESS TO MUTE'}
                      </span>
                    </div>
                  ) : (
                    <div className="crt-await">
                      <div className="crt-await-title">{SLOP_CHANNEL_LABEL}</div>
                      <div className="crt-await-sub">
                        {slopStatus === 'connecting'
                          ? 'TUNING SIGNAL'
                          : 'NO CARRIER'}
                      </div>
                    </div>
                  )
                ) : null}
                {reduced && featured ? (
                  <Stage
                    d={featured}
                    index={0}
                    total={total}
                    lines={staticLines}
                    live={false}
                  />
                ) : cycle ? (
                  <Stage
                    key={cycle.d.key}
                    d={cycle.d}
                    index={cycle.index}
                    total={total}
                    lines={lines}
                    live
                    stageRef={stageRef}
                    scoreRef={scoreRef}
                    barRef={barRef}
                    pctRef={pctRef}
                  />
                ) : !slop ? (
                  // Suppressed on CH 92: the slop overlay above owns the
                  // await treatment there.
                  <div className="crt-await">
                    <div className="crt-await-title">AWAITING SIGNAL</div>
                    <div className="crt-await-sub">
                      {loading ? chrome.scanning : 'NO CARRIER'}
                    </div>
                  </div>
                ) : null}
              </div>
              <div className="crt-scanlines" aria-hidden />
              <div className="crt-rollbar" aria-hidden />
              <div className="crt-vignette" aria-hidden />
              <div className="crt-glass" aria-hidden />
            </button>
          </div>
        </div>
        <div className="crt-chin">
          <span className="crt-brand">CRIBBLE</span>
          <span className="crt-model">
            {slop
              ? // Etiquette: credit the archive whose nodes serve the reels.
                'PUBLIC DOMAIN THEATER · archive.org'
              : chrome.model}
          </span>
          <span className="crt-ledwrap">
            <button
              type="button"
              className="crt-chbtn"
              // flipChannel plays the channel zap itself.
              data-sfx="off"
              onClick={flipChannel}
              aria-pressed={slop}
              aria-label="Change channel — Sloptoons"
            >
              CH
            </button>
            <span ref={ledRef} className="crt-led" data-live={!loading} />
            {loading ? 'SYNC' : 'LIVE'}
          </span>
        </div>
      </div>

      <style jsx global>{`
        .crt-root {
          /* Amber phosphor derived from --lb-gold's dark value (255 214 68)
             pushed toward #FFB000 — pinned locally because the monitor is a
             physical object: the light theme's darkened gold must not tint
             the tube, and the bezel stays dark in both themes. */
          --crt-p: 255 179 25;
          --crt-hi: 255 214 68;
          /* White phosphor (P4, faintly cool) for the dossier structure —
             everything that isn't live data reads in black and white. */
          --crt-w: 236 238 240;
          /* Chromatic misconvergence on the white phosphor: the tube's red
             and blue guns land a pixel apart. Text-shadow only, so it rides
             on the hero name and the halftone portrait without a filter. */
          --crt-ca:
            -1px 0 rgb(255 70 60 / 0.32),
            1px 0 rgb(60 200 255 / 0.32);
          margin: 28px auto 0;
          width: 100%;
          max-width: 780px;
        }
        /* Ember phosphor for the burn board — pinned from the --lb-ember
           ladder the same way amber is pinned from --lb-gold. Everything
           live (tag chip, LED, hexes, figure glow, sweep, PRESS START)
           derives from these two vars. */
        .crt-root[data-theme='ember'] {
          --crt-p: 255 106 26;
          --crt-hi: 255 150 70;
        }

        /* ---- cabinet plastic ---- */
        .crt-bezel {
          position: relative;
          border-radius: 26px;
          padding: 16px 16px 0;
          background: linear-gradient(180deg, #34353c, #1c1d23 9%, #15161b 58%, #0e0f13);
          box-shadow:
            inset 0 1px 0 rgb(255 255 255 / 0.1),
            inset 0 -2px 0 rgb(0 0 0 / 0.65),
            inset 2px 0 2px -1px rgb(255 255 255 / 0.04),
            inset -2px 0 2px -1px rgb(0 0 0 / 0.3),
            0 34px 60px -34px rgb(0 0 0 / 0.75),
            0 10px 26px -14px rgb(0 0 0 / 0.55);
        }
        .crt-screenwrap {
          border-radius: 16px;
          padding: 8px;
          background: linear-gradient(180deg, #060708, #0d0e12 70%, #121318);
          box-shadow:
            inset 0 3px 10px rgb(0 0 0 / 0.9),
            inset 0 -1px 0 rgb(255 255 255 / 0.05);
        }
        .crt-tube {
          border-radius: 12px;
          overflow: hidden;
          transform-origin: 50% 50%;
        }

        /* ---- the glass ---- */
        .crt-screen {
          position: relative;
          display: block;
          width: 100%;
          padding: 0;
          text-align: left;
          border: 0;
          border-radius: 12px;
          cursor: pointer;
          overflow: hidden;
          /* Warm black: the tube keeps its amber cast, pulled back just far
             enough that the white phosphor reads as white, not cream. */
          background: radial-gradient(
            130% 115% at 50% 42%,
            #171109 0%,
            #0c0905 55%,
            #060403 100%
          );
          font-family: var(--font-data), ui-monospace, 'SF Mono', Menlo, monospace;
          color: rgb(var(--crt-w) / 0.85);
        }
        /* The ember tube's warm black leans redder — same depth, the
           phosphor's cast rather than the amber tube's. */
        .crt-root[data-theme='ember'] .crt-screen {
          background: radial-gradient(
            130% 115% at 50% 42%,
            #1a0d07 0%,
            #0d0705 55%,
            #060302 100%
          );
        }
        .crt-screen:disabled {
          cursor: default;
        }
        /* Keyboard focus ring, painted inside: the tube clips overflow, so
           an outline outside the button box never shows, and a negative
           outline-offset proved unreliable under the page zoom. The ring
           lives on a topmost pseudo so the vignette/glass can't dim it. */
        .crt-screen::after {
          content: '';
          position: absolute;
          inset: 3px;
          z-index: 5;
          pointer-events: none;
          border: 2px solid transparent;
          border-radius: 9px;
          /* globals.css still carries an older .crt-screen::after — a 2%
             band swept across the element every 100ms. It landed on this
             ring by name, invisibly, and repainted the tube at 10Hz. */
          background: none;
          animation: none;
        }
        .crt-screen:focus-visible {
          outline: none;
        }
        .crt-screen:focus-visible::after {
          border-color: rgb(var(--crt-p) / 0.85);
        }

        .crt-flicker {
          position: relative;
          display: flex;
          flex-direction: column;
          min-height: 330px;
          padding: 14px 22px 12px;
          /* The ambient timer nudges opacity every 110ms; own layer so the
             flicker composites instead of repainting every text-shadow. */
          will-change: opacity, transform;
        }

        .crt-chrome {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding-bottom: 8px;
          border-bottom: 1px solid rgb(var(--crt-w) / 0.26);
          font-size: 9px;
          letter-spacing: 0.3em;
          color: rgb(var(--crt-w) / 0.5);
          text-shadow: 0 0 5px rgb(var(--crt-w) / 0.25);
        }
        .crt-chrome-right {
          display: flex;
          flex: none;
          align-items: center;
          gap: 14px;
        }
        .crt-hexes {
          display: block;
          overflow: visible;
        }
        .crt-hexes polygon {
          fill: transparent;
          stroke: rgb(var(--crt-w) / 0.42);
          stroke-width: 1;
        }
        .crt-hexes polygon[data-state='seen'] {
          fill: rgb(var(--crt-w) / 0.22);
        }
        .crt-hexes polygon[data-state='on'] {
          fill: rgb(var(--crt-p));
          stroke: rgb(var(--crt-hi));
          filter: drop-shadow(0 0 3px rgb(var(--crt-p) / 0.85));
        }
        .crt-chrome-ch {
          color: rgb(var(--crt-p));
          text-shadow: 0 0 6px rgb(var(--crt-p) / 0.5);
        }

        /* ---- attract stage: the personnel dossier ---- */
        .crt-stage {
          display: flex;
          flex: 1;
          flex-direction: column;
          padding-top: 10px;
          text-shadow: 0 0 5px rgb(var(--crt-w) / 0.2);
        }

        /* header lockup: mark · NAME ──┘ PILOT 001/387 */
        .crt-head {
          display: flex;
          align-items: center;
          gap: 10px;
          min-height: 28px;
        }
        .crt-mark {
          flex: none;
          width: 13px;
          height: 12px;
          background: rgb(var(--crt-w) / 0.9);
          /* Delta with a notch cut up the middle — the dossier issuer's mark. */
          clip-path: polygon(50% 0, 100% 100%, 63% 100%, 50% 46%, 37% 100%, 0 100%);
        }
        .crt-mark[data-top='true'] {
          background: rgb(var(--crt-p));
          filter: drop-shadow(0 0 4px rgb(var(--crt-p) / 0.85));
        }
        .crt-name {
          overflow: hidden;
          max-width: 62%;
          font-family: var(--font-pixel);
          font-size: clamp(13px, 2.2vw, 19px);
          line-height: 1.3;
          color: rgb(var(--crt-w));
          text-overflow: ellipsis;
          white-space: nowrap;
          text-shadow:
            var(--crt-ca),
            0 0 10px rgb(var(--crt-w) / 0.32);
        }
        .crt-knee {
          position: relative;
          flex: 1;
          align-self: flex-end;
          min-width: 26px;
          height: 10px;
          margin-bottom: 6px;
        }
        .crt-knee::before {
          content: '';
          position: absolute;
          right: 13px;
          bottom: 0;
          left: 0;
          height: 1px;
          background: rgb(var(--crt-w) / 0.36);
        }
        .crt-knee::after {
          content: '';
          position: absolute;
          right: 0;
          bottom: 0;
          width: 14px;
          height: 1px;
          background: rgb(var(--crt-w) / 0.36);
          transform-origin: 0 50%;
          transform: rotate(-45deg);
        }
        .crt-idx {
          flex: none;
          /* Fixed advance so the knee doesn't chase the typewriter. */
          min-width: 15ch;
          font-size: 9px;
          letter-spacing: 0.22em;
          color: rgb(var(--crt-w) / 0.62);
          white-space: nowrap;
        }

        /* the card */
        .crt-body {
          display: flex;
          flex: 1;
          align-items: center;
          padding: 10px 0 8px;
        }
        .crt-card {
          display: flex;
          width: 100%;
          align-items: center;
          gap: 22px;
          padding: 10px 14px 10px 10px;
          border: 1px solid rgb(var(--crt-w) / 0.32);
          border-radius: 6px;
          box-shadow:
            inset 0 0 0 1px rgb(0 0 0 / 0.4),
            0 0 0 1px rgb(var(--crt-w) / 0.04);
        }
        .crt-av {
          flex: none;
          padding: 5px;
          border: 1px solid rgb(var(--crt-w) / 0.3);
          /* Quilted backing plate behind the halftone, like the ID photo's
             studio backdrop. */
          background:
            repeating-linear-gradient(
              45deg,
              rgb(var(--crt-w) / 0.045) 0 1px,
              transparent 1px 8px
            ),
            repeating-linear-gradient(
              -45deg,
              rgb(var(--crt-w) / 0.045) 0 1px,
              transparent 1px 8px
            ),
            rgb(var(--crt-w) / 0.025);
          font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
          font-size: 8px;
          line-height: 8px;
          letter-spacing: 0;
          text-shadow: var(--crt-ca);
        }
        .crt-av-row {
          height: 8px;
          white-space: pre;
        }
        .crt-av-img {
          display: block;
          width: 144px;
          height: 144px;
          image-rendering: pixelated;
          filter: grayscale(1) contrast(1.35) brightness(0.92);
        }
        .crt-data {
          display: flex;
          min-width: 0;
          flex: 1;
          flex-direction: column;
          gap: 7px;
        }

        /* tags row: [RANK #01] @callsign ● ONLINE */
        .crt-tags {
          display: flex;
          align-items: center;
          gap: 10px;
          min-height: 16px;
          font-size: 10px;
          letter-spacing: 0.18em;
          color: rgb(var(--crt-w) / 0.72);
        }
        .crt-tag {
          flex: none;
          padding: 3px 7px 2px 8px;
          background: rgb(var(--crt-p));
          font-size: 9px;
          font-weight: 600;
          letter-spacing: 0.24em;
          color: #0d0905;
          text-shadow: none;
          box-shadow:
            0 0 10px rgb(var(--crt-p) / 0.45),
            0 0 26px rgb(var(--crt-p) / 0.2);
        }
        .crt-user {
          overflow: hidden;
          min-width: 0;
          text-overflow: ellipsis;
          /* One line always: a wrapping callsign would change the stage
             height between dossiers (and against AWAITING SIGNAL). */
          white-space: nowrap;
        }
        .crt-status {
          display: flex;
          flex: none;
          align-items: center;
          gap: 5px;
          margin-left: auto;
          font-size: 9px;
          letter-spacing: 0.22em;
          color: rgb(var(--crt-w) / 0.45);
        }
        .crt-status::before {
          content: '';
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: rgb(var(--crt-w) / 0.22);
        }
        .crt-status[data-on='true'] {
          color: rgb(var(--crt-hi) / 0.9);
          text-shadow: 0 0 6px rgb(var(--crt-p) / 0.5);
        }
        .crt-status[data-on='true']::before {
          background: rgb(var(--crt-p));
          box-shadow: 0 0 6px rgb(var(--crt-p) / 0.9);
        }

        /* data bars + codes: the TOUR START / HA: block */
        .crt-grid {
          display: flex;
          justify-content: space-between;
          gap: 14px;
        }
        .crt-bars {
          display: flex;
          min-width: 0;
          /* Bars take the left ~60% of the column, codes sit flush right —
             the reference card's TOUR START / HA: split. */
          flex: 0 1 62%;
          flex-direction: column;
          gap: 3px;
        }
        .crt-bar {
          display: flex;
          align-items: center;
          gap: 8px;
          height: 15px;
          padding: 0 8px;
          overflow: hidden;
          border-left: 2px solid rgb(var(--crt-w) / 0.55);
          background: rgb(var(--crt-w) / 0.1);
          font-size: 9px;
          line-height: 15px;
          letter-spacing: 0.2em;
          color: rgb(var(--crt-w) / 0.9);
          white-space: nowrap;
          /* GSAP wipes these open from the rule. */
          transform-origin: 0 50%;
        }
        .crt-bar-k {
          min-width: 6ch;
          color: rgb(var(--crt-w) / 0.5);
        }
        .crt-codes {
          display: flex;
          flex: none;
          flex-direction: column;
          gap: 3px;
          font-size: 9px;
          letter-spacing: 0.2em;
          color: rgb(var(--crt-w) / 0.6);
          white-space: nowrap;
        }
        .crt-code {
          display: flex;
          align-items: center;
          gap: 6px;
          height: 15px;
          line-height: 15px;
        }
        .crt-code-k {
          color: rgb(var(--crt-w) / 0.38);
        }

        /* the big number */
        .crt-label {
          font-size: 8px;
          letter-spacing: 0.34em;
          color: rgb(var(--crt-w) / 0.45);
        }
        .crt-scorewrap {
          display: flex;
          align-items: baseline;
          gap: 12px;
          margin-top: 2px;
          padding-bottom: 5px;
          border-bottom: 1px solid rgb(var(--crt-w) / 0.26);
        }
        .crt-score {
          display: inline-block;
          font-family: var(--font-pixel);
          font-size: clamp(17px, 3vw, 26px);
          color: rgb(var(--crt-p));
          text-shadow:
            0 0 12px rgb(var(--crt-p) / 0.65),
            0 0 36px rgb(var(--crt-p) / 0.3);
        }
        .crt-barline {
          display: flex;
          align-items: baseline;
          gap: 8px;
          font-size: 12px;
          color: rgb(var(--crt-p));
        }
        .crt-bracket {
          color: rgb(var(--crt-w) / 0.4);
        }
        .crt-barcells {
          font-family: ui-monospace, 'SF Mono', Menlo, monospace;
          letter-spacing: 1px;
          text-shadow: 0 0 6px rgb(var(--crt-p) / 0.55);
        }
        .crt-pct {
          font-size: 10px;
          color: rgb(var(--crt-w) / 0.7);
          white-space: pre;
        }
        .crt-sparkline {
          display: flex;
          align-items: baseline;
          gap: 8px;
          min-height: 13px;
          font-size: 11px;
          color: rgb(var(--crt-w) / 0.5);
        }

        /* footer: PRESS START + the cycle ruler */
        .crt-foot {
          display: flex;
          align-items: flex-end;
          justify-content: space-between;
          gap: 16px;
          margin-top: auto;
          padding-top: 10px;
          border-top: 1px solid rgb(var(--crt-w) / 0.22);
        }
        .crt-hint {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 9px;
          letter-spacing: 0.3em;
          color: rgb(var(--crt-hi) / 0.85);
          text-shadow: 0 0 8px rgb(var(--crt-p) / 0.45);
        }
        .crt-screen:hover .crt-hint,
        .crt-screen:focus-visible .crt-hint {
          color: rgb(var(--crt-hi));
        }
        .crt-cursor {
          display: inline-block;
        }
        .crt-cur-off {
          visibility: hidden;
        }
        .crt-ruler {
          position: relative;
          display: block;
          flex: none;
          width: 144px;
          height: 17px;
        }
        .crt-ruler-ticks {
          position: absolute;
          bottom: 8px;
          left: 8px;
          width: 129px;
          height: 6px;
          border-bottom: 1px solid rgb(var(--crt-w) / 0.42);
          background:
            linear-gradient(90deg, rgb(var(--crt-w) / 0.4) 0 1px, transparent 1px) 0 100% /
              4px 3px repeat-x,
            linear-gradient(90deg, rgb(var(--crt-w) / 0.62) 0 1px, transparent 1px) 0 100% /
              16px 6px repeat-x;
        }
        .crt-ruler-nums {
          position: absolute;
          right: 0;
          bottom: 0;
          left: 0;
          display: grid;
          grid-template-columns: repeat(9, 1fr);
          font-size: 6px;
          line-height: 6px;
          letter-spacing: 0;
          text-align: center;
          color: rgb(var(--crt-w) / 0.42);
        }
        .crt-sweep {
          position: absolute;
          bottom: 8px;
          left: 7px;
          width: 2px;
          height: 9px;
          background: rgb(var(--crt-p));
          box-shadow: 0 0 6px rgb(var(--crt-p) / 0.9);
          /* GSAP retargets x across the whole cycle. */
          will-change: transform;
        }

        /* ---- awaiting signal ---- */
        .crt-await {
          position: relative;
          z-index: 1;
          display: flex;
          flex: 1;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 14px;
        }
        .crt-await-title {
          font-family: var(--font-pixel);
          font-size: clamp(14px, 2.6vw, 22px);
          color: rgb(var(--crt-hi));
          text-shadow:
            0 0 12px rgb(var(--crt-p) / 0.65),
            0 0 34px rgb(var(--crt-p) / 0.3);
          animation: crt-await-blink 1.7s steps(2, jump-none) infinite;
        }
        .crt-await-sub {
          font-size: 9px;
          letter-spacing: 0.34em;
          color: rgb(var(--crt-p) / 0.6);
          text-shadow: 0 0 6px rgb(var(--crt-p) / 0.4);
        }
        @keyframes crt-await-blink {
          50% {
            opacity: 0.4;
          }
        }

        /* ---- CH 92 SLOPTOONS (pirate channel) ---- */
        /* The attract stage stays mounted so its paused GSAP timeline
           keeps its nodes (and resumes exactly where it parked on
           flip-back) — display:none because GSAP owns inline opacity
           and visibility on these elements. */
        .crt-root[data-channel='slop'] .crt-stage {
          display: none;
        }
        .crt-chrome-ch {
          cursor: pointer;
        }
        .crt-chrome-ch:hover,
        .crt-chrome-ch:focus-visible {
          color: rgb(var(--crt-hi));
          outline: none;
          text-shadow: 0 0 8px rgb(var(--crt-p) / 0.6);
        }
        /* Sits where the attract footer would: same rule, same seat. */
        .crt-slop-hint {
          position: relative;
          margin-top: auto;
          padding-top: 10px;
          border-top: 1px solid rgb(var(--crt-w) / 0.22);
        }

        /* ---- tube physics overlays ---- */
        .crt-scanlines {
          position: absolute;
          inset: 0;
          pointer-events: none;
          background:
            repeating-linear-gradient(
              0deg,
              rgb(0 0 0 / 0.3) 0px,
              rgb(0 0 0 / 0.3) 1px,
              transparent 1px,
              transparent 3px
            ),
            repeating-linear-gradient(
              90deg,
              rgb(0 0 0 / 0.07) 0px,
              rgb(0 0 0 / 0.07) 1px,
              transparent 1px,
              transparent 3px
            );
        }
        .crt-rollbar {
          position: absolute;
          top: 0;
          right: 0;
          left: 0;
          height: 14%;
          pointer-events: none;
          background: linear-gradient(
            180deg,
            transparent,
            rgb(var(--crt-p) / 0.05) 40%,
            rgb(255 255 255 / 0.05) 55%,
            transparent
          );
          transform: translateY(-120%);
          will-change: transform;
          animation: crt-rollbar 6.8s linear infinite;
        }
        @keyframes crt-rollbar {
          to {
            transform: translateY(760%);
          }
        }
        /* The noise sheet overhangs the screen by one tile (160×96) so the
           crawl can ride transform instead of background-position. The
           screen's overflow:hidden clips the overhang. */
        .crt-static {
          position: absolute;
          inset: -96px 0 0 -160px;
          pointer-events: none;
          opacity: 0;
          /* Black-and-white snow — dead air between dossiers is monochrome,
             the phosphor only comes back once a channel locks. */
          background-color: #070706;
          /* Pre-graded snow (scripts/make-perf-textures.mjs): the same
             monochrome the old turbulence + filter chain produced. */
          background-image: url('/textures/crt-static-160.png');
          background-size: 160px 160px;
          will-change: transform;
          animation: crt-static-crawl 0.42s steps(5) infinite;
        }
        /* Near-opaque: the phosphor-graded feed ghosting through neutral
           snow reads as an olive cast rather than a weak signal. */
        .crt-static[data-on='true'] {
          opacity: 0.96;
        }
        @keyframes crt-static-crawl {
          to {
            transform: translate3d(160px, 96px, 0);
          }
        }
        .crt-vignette {
          position: absolute;
          inset: 0;
          pointer-events: none;
          border-radius: inherit;
          /* The tube's deep edge used to be a 68px + 8px inset box-shadow,
             re-blurred on every repaint of the screen under it. These
             stops are that falloff sampled along one edge; each band is a
             radial gradient stretched flat (a ramp the rasterizer caches)
             rather than a linear one. */
          --crt-edge:
            rgb(0 0 0 / 0.668) 0%, rgb(0 0 0 / 0.583) 2%, rgb(0 0 0 / 0.495) 4%,
            rgb(0 0 0 / 0.42) 6%, rgb(0 0 0 / 0.37) 8%, rgb(0 0 0 / 0.317) 12%,
            rgb(0 0 0 / 0.258) 20%, rgb(0 0 0 / 0.191) 30%, rgb(0 0 0 / 0.133) 40%,
            rgb(0 0 0 / 0.087) 50%, rgb(0 0 0 / 0.053) 60%, rgb(0 0 0 / 0.03) 70%,
            rgb(0 0 0 / 0.016) 80%, rgb(0 0 0 / 0.0075) 90%, transparent 100%;
          background:
            radial-gradient(ellipse 1000000% 100% at 50% 0, var(--crt-edge)) top / 100% 100px
              no-repeat,
            radial-gradient(ellipse 1000000% 100% at 50% 100%, var(--crt-edge)) bottom / 100%
              100px no-repeat,
            radial-gradient(ellipse 100% 1000000% at 0 50%, var(--crt-edge)) left / 100px 100%
              no-repeat,
            radial-gradient(ellipse 100% 1000000% at 100% 50%, var(--crt-edge)) right / 100px
              100% no-repeat,
            radial-gradient(
              118% 102% at 50% 50%,
              transparent 56%,
              rgb(0 0 0 / 0.3) 78%,
              rgb(0 0 0 / 0.66) 100%
            );
        }
        .crt-glass {
          position: absolute;
          inset: 0;
          pointer-events: none;
          background:
            linear-gradient(
              112deg,
              rgb(255 255 255 / 0.07) 0%,
              rgb(255 255 255 / 0.02) 18%,
              transparent 34%
            ),
            radial-gradient(
              58% 28% at 24% 5%,
              rgb(255 255 255 / 0.08),
              transparent 70%
            );
        }

        /* ---- chin: brand plate + live LED ---- */
        .crt-chin {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 13px 10px 15px;
        }
        .crt-brand {
          font-family: var(--font-pixel);
          font-size: 10px;
          letter-spacing: 0.1em;
          color: rgb(255 255 255 / 0.42);
        }
        .crt-model {
          overflow: hidden;
          font-family: var(--font-data), ui-monospace, Menlo, monospace;
          font-size: 8px;
          letter-spacing: 0.3em;
          color: rgb(255 255 255 / 0.2);
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .crt-ledwrap {
          display: flex;
          flex: none;
          align-items: center;
          gap: 6px;
          font-family: var(--font-data), ui-monospace, Menlo, monospace;
          font-size: 8px;
          letter-spacing: 0.26em;
          color: rgb(255 255 255 / 0.35);
        }
        .crt-led {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: rgb(var(--crt-p));
          box-shadow: 0 0 9px rgb(var(--crt-p) / 0.9);
        }
        .crt-led[data-live='false'] {
          background: #8a4a3a;
          box-shadow: 0 0 7px rgb(255 110 80 / 0.55);
        }
        .crt-chbtn {
          padding: 2px 7px;
          border: 1px solid rgb(255 255 255 / 0.22);
          border-radius: 4px;
          background: transparent;
          font-family: var(--font-data), ui-monospace, Menlo, monospace;
          font-size: 8px;
          letter-spacing: 0.26em;
          color: rgb(255 255 255 / 0.42);
          cursor: pointer;
        }
        .crt-chbtn:hover,
        .crt-chbtn:focus-visible {
          border-color: rgb(255 255 255 / 0.45);
          color: rgb(255 255 255 / 0.7);
        }
        .crt-chbtn[aria-pressed='true'] {
          border-color: rgb(var(--crt-p) / 0.6);
          color: rgb(var(--crt-p));
          box-shadow: 0 0 8px rgb(var(--crt-p) / 0.35);
        }

        /* ---- small screens ---- */
        @media (max-width: 640px) {
          .crt-bezel {
            border-radius: 20px;
            padding: 11px 11px 0;
          }
          .crt-screenwrap {
            border-radius: 12px;
            padding: 6px;
          }
          /* Every stage row is fixed-height (head, tags, two bars, figure,
             bar), so this seats the tallest loaded dossier exactly and
             AWAITING floors on the same value — no layout shift. */
          .crt-flicker {
            min-height: 272px;
            padding: 12px 14px 10px;
          }
          .crt-chrome {
            letter-spacing: 0.22em;
          }
          .crt-chrome-right {
            gap: 10px;
          }
          /* Ten hexes at full size crowd the channel readout off a 360px
             tube; the viewBox scales them down together. */
          .crt-hexes {
            width: 72px;
            height: auto;
          }
          .crt-head {
            gap: 8px;
            min-height: 24px;
          }
          .crt-mark {
            width: 11px;
            height: 10px;
          }
          .crt-name {
            max-width: 58%;
          }
          .crt-idx {
            min-width: 0;
            font-size: 8px;
            letter-spacing: 0.14em;
          }
          .crt-body {
            padding: 8px 0 6px;
          }
          .crt-card {
            gap: 10px;
            padding: 6px 8px 6px 6px;
          }
          .crt-av {
            padding: 3px;
            font-size: 5px;
            line-height: 5px;
            /* A 1px gun offset on 3px-wide cells smears the halftone into
               mush; the phone tube converges perfectly. */
            text-shadow: none;
          }
          .crt-av-row {
            height: 5px;
          }
          .crt-av-img {
            width: 90px;
            height: 90px;
          }
          .crt-data {
            gap: 6px;
          }
          .crt-tags {
            gap: 8px;
            min-height: 14px;
          }
          .crt-tag {
            padding: 2px 5px 1px 6px;
            font-size: 8px;
            letter-spacing: 0.18em;
          }
          /* Tighter tracking so "@name" clears the phone data column
             before the nowrap ellipsis regime kicks in. */
          .crt-user {
            font-size: 9px;
            letter-spacing: 0.12em;
          }
          /* The status collapses to its LED on phones: the lit dot already
             says ONLINE, and the word was truncating the callsign. */
          .crt-status-t {
            display: none;
          }
          /* The codes are the first thing the phone column drops: the two
             bars alone need the full width for long values. */
          .crt-codes {
            display: none;
          }
          .crt-bars {
            flex: 1 1 auto;
          }
          .crt-bar {
            gap: 6px;
            height: 14px;
            padding: 0 6px;
            font-size: 8px;
            line-height: 14px;
            letter-spacing: 0.16em;
          }
          /* 9px keeps the full "[ cells ] 100%" run inside the 390px tube —
             at 10px the percentage clipped off the right edge. */
          .crt-barline {
            font-size: 9px;
          }
          .crt-barcells {
            letter-spacing: 0;
          }
          .crt-pct {
            font-size: 9px;
          }
          /* Pure-texture telemetry: 22 glyphs never fit the phone data
             column — dropped whole rather than shrunk into mush. */
          .crt-sparkline {
            display: none;
          }
          .crt-hint {
            letter-spacing: 0.2em;
          }
          /* PRESS START owns the phone footer; the ruler is desktop
             furniture (the hex strip still shows rotation position). */
          .crt-ruler {
            display: none;
          }
          .crt-model {
            display: none;
          }
        }

        /* Inside the framed card the data column is ~174px at 360w and
           ~204px at 390w. A season-scale 9-glyph figure ("9,999,999") plus
           its label needs ~185px, and the full "PWR [ cells ] 100%" run
           needs ~180px — the labels are the decoration here, so they drop
           and the digits and cells keep their size (the data bars still
           carry labels). */
        @media (max-width: 420px) {
          .crt-scorewrap .crt-label,
          .crt-barline .crt-label {
            display: none;
          }
        }

        /* Narrow phones (≤374px): the 18-cell bar run, its %, and a
           7-digit figure only clear the tube if the avatar cedes a step —
           4px cells keep the sprite readable while freeing ~22px. */
        @media (max-width: 374px) {
          .crt-av {
            font-size: 4px;
            line-height: 4px;
          }
          .crt-av-row {
            height: 4px;
          }
          .crt-av-img {
            width: 72px;
            height: 72px;
          }
          .crt-card {
            gap: 10px;
          }
          .crt-barline {
            gap: 6px;
          }
          /* The burn tube's longest hint (PRESS START ─ OPEN CURSOR.COM
             PROFILE, 37 glyphs) runs ~285px at 0.2em tracking — 20px past
             a 360px tube's column, where it wrapped to two lines. Tighter
             tracking keeps it on one; GLOBAL's shorter hint is untouched. */
          .crt-root[data-theme='ember'] .crt-hint {
            letter-spacing: 0.12em;
          }
        }

        /* Gecko has no cheap path for these: it re-blurs every shadow and
           drop-shadow on the tube each time anything on it changes. The
           tight phosphor glows on the hero readouts stay; the blanket 5px
           haze, the 1px colour fringe on the ~540 portrait cells and the
           wide cabinet shadow go. Other engines keep all of it. */
        html[data-engine='gecko'] .crt-bezel {
          box-shadow:
            inset 0 1px 0 rgb(255 255 255 / 0.1),
            inset 0 -2px 0 rgb(0 0 0 / 0.65),
            inset 2px 0 2px -1px rgb(255 255 255 / 0.04),
            inset -2px 0 2px -1px rgb(0 0 0 / 0.3),
            0 12px 24px -16px rgb(0 0 0 / 0.65);
        }
        html[data-engine='gecko'] .crt-flicker {
          will-change: auto;
        }
        html[data-engine='gecko'] .crt-chrome,
        html[data-engine='gecko'] .crt-stage,
        html[data-engine='gecko'] .crt-av {
          text-shadow: none;
        }
        html[data-engine='gecko'] .crt-hexes polygon[data-state='on'],
        html[data-engine='gecko'] .crt-mark[data-top='true'] {
          filter: none;
        }

        /* Reduced motion (or the in-app kill switch): every CSS loop on the
           monitor parks — the static featured card carries the hero. */
        .crt-root[data-reduced='true'] .crt-static,
        .crt-root[data-reduced='true'] .crt-rollbar,
        .crt-root[data-reduced='true'] .crt-await-title {
          animation: none;
        }
        @media (prefers-reduced-motion: reduce) {
          .crt-static,
          .crt-rollbar,
          .crt-await-title {
            animation: none;
          }
        }
        /* Off screen, frozen under a modal, or in a hidden tab. */
        .crt-root[data-paused='true'] * {
          animation-play-state: paused !important;
        }
      `}</style>
    </section>
  )
})
