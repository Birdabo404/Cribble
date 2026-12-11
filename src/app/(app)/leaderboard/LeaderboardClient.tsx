'use client'

// Leaderboard v4 — "the arena".
//
// Solid panels instead of liquid glass, medals instead of the house accent:
// neon-gold champion, platinum runner-up, ember third. Scores are the
// loudest thing on the page (Press Start 2P everywhere a number matters).
// Every row opens an animated player profile card; the CRT attract hero
// showcases the top of the standings.
//
// Live engine: 15s polling + refetch on tab focus, FLIP row re-ordering,
// server-persisted rank movement arrows (migration 012), score-gain pops,
// and chase/defend gap read-outs on the sticky "you" bar.

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { fetchMe as requestMe } from '@/lib/client/fetchMe'
import { prefersReducedMotion } from '@/lib/motion'
import { observeOffstage } from '@/lib/stageVisibility'
import { countdownTo, type SeasonState } from '@/lib/season'
import AnimatedCounter from '@/components/AnimatedCounter'
import {
  formatCompact,
  formatNumber,
  formatRelative
} from '@/components/dashboard-v2/format'
import {
  IconChevronLeft,
  IconChevronRight,
  IconChevronsRight,
  IconHourglass,
  IconPulse,
  IconSearch,
  IconTrophy,
  IconUsers,
  MoveGlyph,
  ToolIcon
} from '@/components/leaderboard/icons'
import { PlateLayer } from '@/components/cosmetics/PlateLayer'
import { AiBoard } from '@/components/leaderboard/AiBoard'
import {
  STAT_BAR_GRID_CLS,
  STAT_CELL_CLS,
  STAT_HINT_CLS,
  STAT_ICON_SIZE,
  STAT_LABEL_CLS,
  STAT_VALUE_CLS
} from '@/components/leaderboard/statBarClasses'
import { BurnSeg } from '@/components/leaderboard/burn/BurnSeg'
import { BurnStyles } from '@/components/leaderboard/burn/BurnStyles'
import { StandingsScopeMenu } from '@/components/leaderboard/StandingsScopeMenu'
import { StandingsCountryMenu } from '@/components/leaderboard/StandingsCountryMenu'
import {
  campsOnBoard,
  countriesOnBoard,
  countryLabel,
  cutLabel,
  primaryToolName,
  rowsInCut,
  type CampId,
  type StandingsCut
} from '@/components/leaderboard/standingsScope'
import { CrtAttract, HeroTitle } from '@/components/leaderboard/CrtAttract'
import { CrtToggle } from '@/components/leaderboard/CrtToggle'
import { CursorClaimPrompt } from '@/components/leaderboard/CursorClaimPrompt'
import { LeaderboardScrollRuntime } from '@/components/leaderboard/LeaderboardScrollRuntime'
import { PlayerCard, type ChaseInfo } from '@/components/leaderboard/PlayerCard'
import { RankAvatar } from '@/components/leaderboard/RankRegalia'
import { TeamBoard } from '@/components/leaderboard/TeamBoard'
import { TokenBoard, type BurnSource } from '@/components/leaderboard/TokenBoard'
import { useCrtHidden } from '@/components/leaderboard/useCrtHidden'
import { useSettingsModal } from '@/components/settings/SettingsModalContext'
import { medalA, medalFor, medalGlow, type LeaderRow } from '@/components/leaderboard/types'
import { TeamMiniLogo } from '@/components/premium/TeamMiniLogo'
import { VerifiedBadge } from '@/components/premium/VerifiedBadge'
import { getPlate } from '@/lib/cosmetics/plates'
import { isProTier } from '@/lib/entitlements'

const PAGE_SIZE = 25
const POLL_MS = 15_000
const FLASH_MS = 2_400

/** Which board is on stage: the season race, lifetime standings, voluntary
 *  token burn, the machines (ai), or the companies (teams). */
type BoardView = 'season' | 'alltime' | 'tokens' | 'ai' | 'teams'

/** The two standings windows. They live in the scope menu with the camp
 *  cut, so the word "season" keeps a single meaning on the tab row. */
type StandingsWindow = Extract<BoardView, 'season' | 'alltime'>

const BOARD_TABS: { id: BoardView; label: string }[] = [
  // The standings tab reads GLOBAL; SEASON/ALL-TIME and the camp cut
  // live in the scope menu, so the word "season" keeps a single meaning.
  { id: 'season', label: 'GLOBAL' },
  { id: 'tokens', label: 'TOKENS' },
  { id: 'ai', label: 'AI' },
  { id: 'teams', label: 'TEAMS' }
]

/** The two pilot standings views — the only ones that own the pilot
 *  chrome (CRT hero, stat bar, standings table) and the 15s poll. TOKENS,
 *  AI, and TEAMS render self-fetching boards instead. */
const isStandingsView = (v: BoardView): v is StandingsWindow =>
  v === 'season' || v === 'alltime'

/** Deep-link guard for ?view= — anything unrecognized lands on the race. */
const isBoardView = (v: string | null): v is BoardView =>
  v === 'season' || v === 'alltime' || v === 'tokens' || v === 'ai' || v === 'teams'

/** One score-gain pop: the points gained between two polls, a per-pop tilt
 *  so repeat pops don't stamp identically, and a stamp that remounts the
 *  span (key change) so the CSS animation restarts on back-to-back gains. */
type ScoreFlash = { amount: number; tilt: number; stamp: number }

// Thin page shell: useSearchParams in a client page must sit under a
// Suspense boundary or the build bails the whole route out of static
// rendering. The arena itself is unchanged one level down.
export default function LeaderboardClient() {
  return (
    <Suspense fallback={null}>
      <LeaderboardArena />
    </Suspense>
  )
}

function LeaderboardArena() {
  const searchParams = useSearchParams()

  const [rows, setRows] = useState<LeaderRow[]>([])
  const [currentUserId, setCurrentUserId] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  // ?view= is read once at mount (deep links like /leaderboard?view=tokens);
  // tab clicks after that stay client state only. ?view=global is an alias
  // for the standings (the tab label reads GLOBAL; the id stays 'season').
  const [view, setView] = useState<BoardView>(() => {
    const requested = searchParams.get('view')
    if (requested === 'global') return 'season'
    return isBoardView(requested) ? requested : 'season'
  })
  // Two stacking filters on the player race. Null is the full window. A
  // camp re-ranks the pilots whose #1 tool is that machine; a country
  // re-ranks the pilots whose latest sync is that country.
  const [camp, setCamp] = useState<CampId | null>(null)
  const [country, setCountry] = useState<string | null>(null)
  const cut = useMemo<StandingsCut>(() => ({ camp, country }), [camp, country])
  const [seasonMeta, setSeasonMeta] = useState<SeasonState | null>(null)
  const [playingNow, setPlayingNow] = useState<number | null>(null)

  // COIN-UP wiring: the auto-surfaced opt-in prompt lives at page level
  // so it covers every tab. Linking bumps linkedStamp (mounted boards
  // refetch their stale unlinked state); the success CTA forces the burn
  // board onto its CURSOR source. claimPromptOpen joins the freeze so
  // the modal's backdrop blur isn't re-sampling an animating arena.
  const [burnSource, setBurnSource] = useState<BurnSource | null>(null)
  const [linkedStamp, setLinkedStamp] = useState<number | null>(null)
  const [claimPromptOpen, setClaimPromptOpen] = useState(false)
  // The JOIN-button instance of the same modal (inside CursorBoard) —
  // separate state so the two open paths can't fight over one boolean.
  const [joinOptInOpen, setJoinOptInOpen] = useState(false)

  // The poll callbacks read the current view through a ref so the
  // mount effect below never has to re-subscribe on view flips.
  const viewRef = useRef<BoardView>(view)
  viewRef.current = view

  // Whichever standings window was live last, so the top SEASON tab
  // returns to it after a detour through TOKENS / AI / TEAMS. Seeded
  // from the deep link so ?view=alltime survives that round trip.
  const lastStandingsView = useRef<StandingsWindow>(
    isStandingsView(view) ? view : 'season'
  )

  // Pilot chrome (CRT hero, stat bar, standings) only exists on the
  // standings views — AI and TEAMS hide all of it.
  const isStandings = isStandingsView(view)
  const { hidden: crtHidden, showCrt, toggle: toggleCrtHidden } = useCrtHidden()

  // score-gain pops: userId -> pop payload for the +N floater
  const [flashes, setFlashes] = useState<ReadonlyMap<number, ScoreFlash>>(new Map())
  const prevScores = useRef(new Map<number, number>())
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Monotonic guard: a slow response must never overwrite a newer one
  // (a board-switch fetch and the poll can be in flight simultaneously).
  const fetchSeq = useRef(0)

  const fetchData = useCallback(async () => {
    const seq = ++fetchSeq.current
    const board = viewRef.current === 'alltime' ? 'alltime' : 'season'
    try {
      const res = await fetch(`/api/leaderboard?board=${board}`, { cache: 'no-store' })
      if (!res.ok) return
      const data = await res.json()
      if (seq !== fetchSeq.current) return
      if (!data.success) return
      if (data.season) setSeasonMeta(data.season as SeasonState)
      if (
        typeof data.playingNow === 'number' &&
        Number.isFinite(data.playingNow) &&
        data.playingNow >= 0
      ) {
        setPlayingNow(data.playingNow)
      } else {
        setPlayingNow(null)
      }
      const next: LeaderRow[] = Array.isArray(data.data) ? data.data : []

      // diff scores for the +N pops
      const gained = new Map<number, ScoreFlash>()
      for (const row of next) {
        const old = prevScores.current.get(row.userId)
        if (old !== undefined && row.score > old) {
          gained.set(row.userId, {
            amount: row.score - old,
            tilt: Math.random() * 14 - 7,
            stamp: Date.now()
          })
        }
      }
      prevScores.current = new Map(next.map((r) => [r.userId, r.score]))
      if (gained.size > 0) {
        setFlashes(gained)
        if (flashTimer.current) clearTimeout(flashTimer.current)
        flashTimer.current = setTimeout(() => setFlashes(new Map()), FLASH_MS)
      }

      setRows(next)
    } catch {}
  }, [])

  const fetchMe = useCallback(async () => {
    // Shared /me client cache — on a hard load this reuses the nav
    // shell's request instead of firing a duplicate.
    const result = await requestMe()
    if (!result.ok) return
    const id = result.data.user?.id
    if (id) setCurrentUserId(Number(id))
  }, [])

  // initial load + poll + refetch when the tab regains focus.
  // Hidden tabs skip the poll entirely — the visibility handler refetches
  // the moment the player comes back. The AI and TEAMS views skip it too
  // (their data is server-cached; each board refetches itself), and
  // switching back to a standings board refetches immediately so the
  // pause never shows.
  useEffect(() => {
    Promise.all([fetchData(), fetchMe()]).finally(() => setLoading(false))
    const id = setInterval(() => {
      if (!document.hidden && isStandingsView(viewRef.current)) void fetchData()
    }, POLL_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible' && isStandingsView(viewRef.current)) {
        void fetchData()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
      if (flashTimer.current) clearTimeout(flashTimer.current)
    }
  }, [fetchData, fetchMe])

  const handleViewChange = useCallback(
    (next: BoardView) => {
      const prev = viewRef.current
      if (isStandingsView(next)) lastStandingsView.current = next
      setView((current) => (current === next ? current : next))
      if (isStandingsView(next) && prev !== next) {
        // The two standings boards rank by different scores — a board
        // switch must never read as everyone "gaining" the difference.
        viewRef.current = next
        prevScores.current = new Map()
        setFlashes(new Map())
        skipFlip.current = true
        void fetchData()
      }
    },
    [fetchData]
  )

  const totals = useMemo(
    () => ({
      totalPlayers: rows.length,
      activePlayers: playingNow ?? rows.filter((u) => u.isActive).length
    }),
    [rows, playingNow]
  )

  const me = useMemo(
    () => rows.find((u) => u.userId === currentUserId) || null,
    [rows, currentUserId]
  )

  const attractRows = useMemo(() => rows.slice(0, 10), [rows])
  const leader = rows[0] ?? null
  const topScore = leader?.score ?? 0

  // The hero and the stat bar stay on the full window. The table, the
  // chase, and an open card follow the cut: #1 is the top pilot of that
  // machine or country, and global movement is cleared so it can't sit
  // next to a renumbered rank.
  const camps = useMemo(() => campsOnBoard(rows), [rows])
  const countries = useMemo(() => countriesOnBoard(rows), [rows])
  const scoped = useMemo(() => rowsInCut(rows, cut), [rows, cut])
  const isCut = camp !== null || country !== null

  useEffect(() => {
    if (camp && !camps.some((item) => item.id === camp)) setCamp(null)
  }, [camp, camps])

  useEffect(() => {
    if (country && !countries.some((item) => item.code === country)) setCountry(null)
  }, [country, countries])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return scoped
    return scoped.filter(
      (u) =>
        u.username.toLowerCase().includes(q) ||
        (u.display_name || '').toLowerCase().includes(q)
    )
  }, [scoped, query])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))

  useEffect(() => {
    setPage(1)
  }, [query, cut])

  useEffect(() => {
    if (page > totalPages) setPage(totalPages)
  }, [page, totalPages])

  const paged = useMemo(
    () => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filtered, page]
  )

  const showingFrom = filtered.length === 0 ? 0 : (page - 1) * PAGE_SIZE + 1
  const showingTo = Math.min(page * PAGE_SIZE, filtered.length)

  // ---- FLIP: rows glide to their new positions between polls ----------
  const rowRefs = useRef(new Map<number, HTMLLIElement>())
  const prevTops = useRef(new Map<number, number>())
  const skipFlip = useRef(true)

  // Page/search jumps teleport rows — don't animate those. This must be a
  // layout effect declared BEFORE the FLIP pass: layout effects run in
  // declaration order, so the skip flag is raised before FLIP reads it.
  // (As a plain useEffect it ran after FLIP had already animated the jump.)
  useLayoutEffect(() => {
    skipFlip.current = true
  }, [page, query, cut])

  useLayoutEffect(() => {
    const refs = rowRefs.current
    const previous = prevTops.current
    const next = new Map<number, number>()
    refs.forEach((el, id) => {
      if (el && el.isConnected) next.set(id, el.getBoundingClientRect().top)
    })
    if (!skipFlip.current && !prefersReducedMotion()) {
      next.forEach((top, id) => {
        const old = previous.get(id)
        if (old === undefined) return
        const dy = old - top
        if (Math.abs(dy) < 4) return
        refs.get(id)?.animate(
          [
            { transform: `translateY(${dy}px)`, zIndex: '5' },
            { transform: 'translateY(0)', zIndex: '5' }
          ],
          { duration: 620, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        )
      })
    }
    skipFlip.current = false
    prevTops.current = next
  }, [paged])

  // Rows park their plate and regalia loops while they are off screen
  // (the [data-offstage] rule in globals.css). No wake margin: a parked
  // scene resumes mid-loop, and every plated row left running is repaint
  // work behind the fold.
  const rowStage = useRef(new Map<number, () => void>())
  const setRowRef = useCallback((id: number, el: HTMLLIElement | null) => {
    rowStage.current.get(id)?.()
    rowStage.current.delete(id)
    if (el) {
      rowRefs.current.set(id, el)
      rowStage.current.set(id, observeOffstage(el, '0px'))
    } else {
      rowRefs.current.delete(id)
    }
  }, [])

  // ---- profile card wiring --------------------------------------------
  // The card row is derived from the freshest poll data, so an open card
  // live-updates (score, rank, movement) instead of freezing the stale
  // object captured at click time.
  const selected = useMemo(() => {
    if (selectedId === null) return null
    return (
      scoped.find((u) => u.userId === selectedId) ??
      rows.find((u) => u.userId === selectedId) ??
      null
    )
  }, [scoped, rows, selectedId])
  const handleSelect = useCallback((u: LeaderRow) => setSelectedId(u.userId), [])
  const handleCardClose = useCallback(() => setSelectedId(null), [])

  const chaseFor = useCallback(
    (row: LeaderRow): ChaseInfo | null => {
      // A row on the cut chases inside the cut. A hero opened from the full
      // window — not on this cut — still chases the full board.
      const board = scoped.some((u) => u.userId === row.userId) ? scoped : rows
      if (row.rank === 1) {
        const second = board.find((u) => u.rank === 2)
        return second ? { gap: row.score - second.score, username: second.username } : null
      }
      const above = board.find((u) => u.rank === row.rank - 1)
      return above ? { gap: Math.max(1, above.score - row.score), username: above.username } : null
    },
    [rows, scoped]
  )

  const meScoped = useMemo(
    () => (currentUserId == null ? null : scoped.find((u) => u.userId === currentUserId) ?? null),
    [scoped, currentUserId]
  )

  // Board switch — pilots, the burn, the machines, or the teams. One
  // tablist in the burn board's hairline-cell register (BurnStyles is
  // mounted below for it), rendered in the page's toolbar row on every
  // view except TOKENS, where TokenBoard seats it in its own row under
  // the burn CRT. The GLOBAL tab fronts both standings windows; the
  // scope menu on its right picks the window and the camp, and the
  // country menu beside it narrows to one country.
  const boardTabs = (
    <BurnSeg
      items={BOARD_TABS}
      value={isStandings ? 'season' : view}
      onChange={(id) => handleViewChange(id === 'season' ? lastStandingsView.current : id)}
      ariaLabel="Leaderboard view"
    />
  )

  return (
    <>
      <BurnStyles />

      {/* Scroll friction (desktop fine-pointer only; native fallback
          otherwise). The asteroid shower that used to render here is
          hoisted to AppShell — its fixed layers must stay outside the
          smoothed content. */}
      <LeaderboardScrollRuntime />

      <div
        className={`page-zoom-out lb4-root relative mx-auto max-w-6xl px-4 sm:px-6 pb-16 pt-6 ${
          selected || claimPromptOpen || joinOptInOpen ? 'lb4-freeze' : ''
        }`}
      >
        {/* arena atmosphere — gold spotlight + faint synthwave side washes */}
        <div aria-hidden className="lb4-arena pointer-events-none absolute inset-x-0 top-0 h-[620px]" />

        {/* ---------- title lockup ---------- */}
        {/* The lockup's entrance is a one-shot GSAP timeline inside
            HeroTitle (rules draw, letters slam) instead of the CSS
            lb4-reveal. */}
        <header className="relative mt-3 flex flex-col items-center">
          <HeroTitle
            eyebrow={
              view === 'ai'
                ? 'THE AI'
                : view === 'teams'
                  ? 'THE TEAMS'
                  : view === 'tokens'
                    ? 'THE BURN'
                    : 'GLOBAL'
            }
          />
        </header>

        <main className="mt-7 space-y-5 sm:mt-8">
          {/* ---------- CRT attract mode ---------- */}
          {isStandings && showCrt && (
            <section className="lb4-reveal" style={{ ['--rv' as string]: '90ms' }}>
              <CrtAttract
                rows={attractRows}
                totalPlayers={totals.totalPlayers}
                topScore={topScore}
                loading={loading}
                frozen={Boolean(selected)}
                onSelect={handleSelect}
              />
            </section>
          )}

          {/* ---------- stat bar ---------- */}
          {isStandings && (
            <section
              className="lb4-reveal"
              style={{ ['--rv' as string]: showCrt ? '140ms' : '90ms' }}
            >
              <StatBar
                totalPlayers={totals.totalPlayers}
                activePlayers={totals.activePlayers}
                topScore={topScore}
                leaderName={leader?.username ?? null}
                season={seasonMeta}
              />
            </section>
          )}

          {/* ---------- view controls: the one toolbar row ---------- */}
          {/* Board tabs on the left; on the standings views the scope menu
              (window + camp), the country menu, and the search ride the right side of the
              same row (wrapping below on mobile, search full-width). TOKENS
              owns its own row: the burn CRT mounts inside TokenBoard, so
              the tabs are handed down to sit between its stat strip and
              its list, mirroring this row's place under the GLOBAL hero. */}
          {view !== 'tokens' && (
          <div
            className={`lb4-reveal bb-bar ${isStandings ? '!mt-3' : ''}`}
            style={{ ['--rv' as string]: isStandings && !showCrt ? '140ms' : '190ms' }}
          >
            {boardTabs}

            {isStandings && (
              <div className="bb-bar-tools">
                <StandingsScopeMenu
                  windowId={isStandingsView(view) ? view : 'season'}
                  camp={camp}
                  camps={camps}
                  pilotCount={rows.length}
                  onWindow={handleViewChange}
                  onCamp={setCamp}
                />
                <StandingsCountryMenu
                  country={country}
                  countries={countries}
                  pilotCount={rows.length}
                  signedIn={currentUserId != null}
                  onCountry={setCountry}
                />
                <CrtToggle hidden={crtHidden} onToggle={toggleCrtHidden} />
                <SearchBar value={query} onChange={setQuery} />
              </div>
            )}
          </div>
          )}

          {/* ---------- THE AI LEADERBOARD ---------- */}
          {/* The viewer's faction seeds from their standings row (already
              fetched on mount); unranked viewers resolve inside AiBoard
              via the profile endpoint. */}
          {view === 'ai' && (
            <AiBoard
              viewerUserId={currentUserId}
              viewerTopTool={
                me?.topTools?.[0]?.name ?? (loading ? undefined : null)
              }
            />
          )}

          {/* ---------- THE TEAMS BOARD ---------- */}
          {view === 'teams' && <TeamBoard />}

          {/* ---------- THE TOKEN BURN BOARD ---------- */}
          {view === 'tokens' && (
            <TokenBoard
              burnSource={burnSource}
              linkedStamp={linkedStamp}
              onOptInOpenChange={setJoinOptInOpen}
              frozen={claimPromptOpen}
              toolbar={boardTabs}
            />
          )}

          {/* ---------- intermission: standings locked ---------- */}
          {view === 'season' && seasonMeta?.phase === 'intermission' && (
            <IntermissionBanner state={seasonMeta} delayMs={showCrt ? 220 : 170} />
          )}

          {/* ---------- standings ---------- */}
          {isStandings && (
          <section
            className="lb4-reveal relative"
            style={{ ['--rv' as string]: showCrt ? '250ms' : '190ms' }}
          >
            <div className="lb-panel relative overflow-hidden">
              {/* header strip folded into the panel's top edge */}
              <div className="flex items-baseline justify-between gap-3 border-b border-[rgb(var(--lb-panel-edge)/0.08)] px-4 py-3 md:px-5">
                <h2 className="font-display text-[11px] font-semibold tracking-[0.45em] text-zinc-300">
                  {cutLabel(cut) ?? 'STANDINGS'}
                </h2>
                {!loading && filtered.length > 0 && (
                  <span className="text-[10px] tracking-[0.2em] text-zinc-500 tabular-nums">
                    {showingFrom}–{showingTo} / {formatNumber(filtered.length)}
                  </span>
                )}
              </div>
              <HeaderRow />
              <ul className="relative">
                {loading &&
                  Array.from({ length: 8 }, (_, i) => <SkeletonRow key={i} index={i} />)}
                {!loading && filtered.length === 0 && (
                  <li className="py-14 text-center text-xs tracking-[0.15em] text-zinc-500">
                    {query
                      ? 'No players match that callsign.'
                      : isCut
                        ? 'No pilots match these filters yet.'
                        : 'Standings appear once players start syncing.'}
                  </li>
                )}
                {!loading &&
                  paged.map((u, i) => (
                    <Row
                      key={u.userId}
                      user={u}
                      index={i}
                      topScore={scoped[0]?.score ?? 0}
                      isYou={u.userId === currentUserId}
                      flash={flashes.get(u.userId) ?? null}
                      showMovement={!isCut}
                      onSelect={handleSelect}
                      setRef={setRowRef}
                    />
                  ))}
              </ul>
            </div>

            {!loading && totalPages > 1 && (
              <Pagination page={page} totalPages={totalPages} onPage={setPage} />
            )}

            {/* ---------- sticky YOU bar ---------- */}
            {/* data-lb-dock: while the scroll smoother is live, CSS sticky
                can't work inside the transformed content, so the runtime
                docks this bar itself (see LeaderboardScrollRuntime). */}
            {me && (
              <div
                data-lb-dock
                className="sticky bottom-[max(1rem,env(safe-area-inset-bottom))] z-20 mt-4"
              >
                {meScoped ? (
                  <YouBar
                    me={meScoped}
                    chase={chaseFor(meScoped)}
                    showMovement={!isCut}
                    onSelect={handleSelect}
                  />
                ) : (
                  <CutNote cut={cut} me={me} />
                )}
              </div>
            )}
          </section>
          )}
        </main>

        <footer className="mt-10 flex items-center justify-between text-[10px] tracking-[0.3em] text-zinc-600">
          <span>CRIBBLE · {new Date().getFullYear()}</span>
          <span className="text-zinc-700">{'// the board never sleeps'}</span>
        </footer>

        {selected && (
          <PlayerCard
            row={selected}
            isYou={selected.userId === currentUserId}
            chase={chaseFor(selected)}
            onClose={handleCardClose}
          />
        )}

        {/* ---------- COIN-UP auto prompt ---------- */}
        <CursorClaimPrompt
          onLinked={() => setLinkedStamp(Date.now())}
          onViewBoard={() => {
            setBurnSource('cursor')
            handleViewChange('tokens')
          }}
          onOpenChange={setClaimPromptOpen}
        />

        <style jsx global>{`
          /* arena atmosphere — dark mode gets the full stage lighting */
          .lb4-arena {
            background:
              radial-gradient(46% 340px at 50% -40px, rgb(var(--lb-gold) / 0.1), transparent 70%),
              radial-gradient(30% 300px at 12% 60px, rgb(var(--banner-a) / 0.05), transparent 70%),
              radial-gradient(30% 300px at 88% 60px, rgb(var(--banner-b) / 0.05), transparent 70%);
            mask-image: linear-gradient(180deg, black 55%, transparent);
            -webkit-mask-image: linear-gradient(180deg, black 55%, transparent);
          }
          /* Light mode keeps a deliberate warm gold wash — at the old 0.09
             alpha the dark-amber light gold read as blank white. */
          html.light .lb4-arena {
            background: radial-gradient(50% 340px at 50% -40px, rgb(var(--lb-gold) / 0.16), transparent 70%);
          }

          /* retro-arcade title: white face, gold drop, magenta echo */
          .lb4-title {
            font-size: clamp(19px, 4.4vw, 42px);
            color: rgb(var(--z50));
            letter-spacing: 0.03em;
            text-shadow:
              0 0 26px rgb(var(--lb-gold) / 0.3),
              0.09em 0.09em 0 rgb(var(--lb-gold) / 0.5),
              0.18em 0.18em 0 rgb(var(--banner-a) / 0.22);
          }
          html.light .lb4-title {
            text-shadow:
              0.09em 0.09em 0 rgb(var(--lb-gold) / 0.45),
              0.18em 0.18em 0 rgb(var(--banner-a) / 0.16);
          }

          .lb4-live-dot {
            background: rgb(var(--lb-up));
            box-shadow: 0 0 8px rgb(var(--lb-up) / 0.8);
            animation: lb4-live-pulse 2s ease-in-out infinite;
          }
          @keyframes lb4-live-pulse {
            0%,
            100% {
              opacity: 1;
              transform: scale(1);
            }
            50% {
              opacity: 0.45;
              transform: scale(0.8);
            }
          }

          /* first-paint cascade */
          .lb4-reveal {
            animation: lb4-reveal-in 640ms cubic-bezier(0.22, 1, 0.36, 1) backwards;
            animation-delay: var(--rv, 0ms);
          }
          @keyframes lb4-reveal-in {
            from {
              opacity: 0;
              transform: translateY(14px);
            }
          }

          /* countdown digits tick in place */
          @keyframes lb4-tick {
            0% {
              opacity: 0.3;
              transform: translateY(-3px);
            }
            100% {
              opacity: 1;
              transform: translateY(0);
            }
          }
          .lb4-tick {
            animation: lb4-tick 0.4s ease-out;
            display: inline-block;
            min-width: 1.5ch;
            text-align: center;
          }

          /* score-gain pop — impact bounce, then floats up off the score
             and fades. Every frame carries rotate(var(--gain-rot)) so the
             per-pop tilt stays on for the whole flight. */
          .lb4-gain {
            animation: lb4-gain-float ${FLASH_MS}ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
            pointer-events: none;
          }
          @keyframes lb4-gain-float {
            0% {
              opacity: 0;
              transform: translateY(6px) scale(0.45) rotate(var(--gain-rot, 0deg));
            }
            16% {
              opacity: 1;
              transform: translateY(0) scale(1.22) rotate(var(--gain-rot, 0deg));
            }
            26% {
              transform: translateY(0) scale(0.94) rotate(var(--gain-rot, 0deg));
            }
            38% {
              transform: translateY(0) scale(1) rotate(var(--gain-rot, 0deg));
            }
            70% {
              opacity: 1;
              transform: translateY(-8px) scale(1) rotate(var(--gain-rot, 0deg));
            }
            100% {
              opacity: 0;
              transform: translateY(-20px) scale(1) rotate(var(--gain-rot, 0deg));
            }
          }

          /* row flash when its score just moved */
          .lb4-row-flash {
            animation: lb4-row-glow ${FLASH_MS}ms ease-out;
          }
          @keyframes lb4-row-glow {
            0%,
            100% {
              background-color: transparent;
            }
            15% {
              background-color: rgb(var(--lb-gold) / 0.07);
            }
          }

          /* row entrance stagger on first table paint */
          .lb4-row-in {
            animation: lb4-row-enter 480ms cubic-bezier(0.22, 1, 0.36, 1) backwards;
            animation-delay: var(--rd, 0ms);
          }
          @keyframes lb4-row-enter {
            from {
              opacity: 0;
              transform: translateY(8px);
            }
          }

          /* Stock row — your own unplated row. At rest it is deliberately
             boring: a hairline dashed vacancy frame and the dim □ STOCK
             caption (same register as .lb4-cap). The board never sells at
             rest; leaning in — hover, or keyboard focus anywhere in the row
             (the row button or the link itself) — lifts the frame and
             crossfades the caption into the GET A PLATE → door. Opacity
             only: no transform, no bounce. The CTA span is the in-flow one,
             so the link keeps one width through the swap. */
          .lb4-stock-frame {
            transition: border-color 160ms ease;
          }
          .lb4-stock:hover .lb4-stock-frame,
          .lb4-stock:focus-within .lb4-stock-frame {
            border-color: rgb(var(--lb-panel-edge) / 0.22);
          }
          .lb4-stock-rest,
          .lb4-stock-cta {
            transition: opacity 160ms ease;
          }
          .lb4-stock-cta {
            opacity: 0;
          }
          .lb4-stock:hover .lb4-stock-rest,
          .lb4-stock:focus-within .lb4-stock-rest {
            opacity: 0;
          }
          .lb4-stock:hover .lb4-stock-cta,
          .lb4-stock:focus-within .lb4-stock-cta {
            opacity: 1;
          }

          /* Plated rows are physical nameplates, and the art is a fixed dark
             product (authored against the dark arena panel). In light mode a
             plated row is a RUNWAY DISSOLVE: a single long two-hue ramp —
             white, a pastel blush of the plate's accent (--pa), a descent
             through its deep scene hue (--pb) with the art fading in through
             it — with the steep segment landed in text-free gutters. Only
             the cells over the finished descent — 24H / SCORE / STATUS,
             tagged .lb4-dk — re-declare their palette vars to the dark-theme
             values (zinc text scale, medal hues, movement colors, hairlines —
             and the neon glow multiplier, so the score glow re-lights over
             the art). The TOP TOOL cell is deliberately untagged: it renders
             ink on the blush like a non-plated row, which is what gives the
             ramp its runway. Dark mode is untouched: the bleed layer stays
             hidden, the opaque base stays full-bleed, and PlateLayer keeps
             its default left fade. */
          html.light .lb4-plated .lb4-dk {
            --z50: 250 250 250;
            --z100: 244 244 245;
            --z200: 228 228 231;
            --z300: 212 212 216;
            --z400: 161 161 170;
            --z500: 113 113 122;
            --z600: 82 82 91;
            --z700: 63 63 70;
            --z800: 39 39 42;
            --z900: 24 24 27;
            --z950: 9 9 11;
            --lb-gold: 255 214 68;
            --lb-gold-hi: 255 240 160;
            --lb-silver: 216 228 242;
            --lb-bronze: 255 145 77;
            --lb-score: 252 255 0;
            --lb-up: 74 222 128;
            --lb-down: 251 113 133;
            --lb-delta: 255 95 31;
            --lb-panel-bg: 9 10 13;
            --lb-panel-edge: 255 255 255;
            --lb-glow: 1;
          }

          /* Runway geometry. The identity zone is PURE WHITE — no art, no
             tint — until past the pilot cell (the grey wash that used to sit
             under names was dark art at 8–30% alpha over white). From there
             ONE eased dissolve runs to the score column, built as a matched
             pair: ground (.lb4-bleed) and art (--plate-mask) ride the same
             slow–fast–slow alpha ladder (~0.08 alpha/rem peak on desktop,
             soft shoulders on both ends — plateaus and slope steps are what
             read as a "band"), with the art trailing the ground by ~1.5rem
             (0.65rem mobile) so it always fades in over its own scene hue
             (--pb is the color the art approaches at its left edge), never
             over white — mid-fade stays chromatic instead of washing out to
             grey. The ramp opens as a whisper-alpha blush of the plate's
             ACCENT (--pa, cap 0.05 — a warm pass-through, not a visible
             band) and hands off to --pb while total alpha is ≤ ~0.08: any
             momentary sRGB desaturation between the two hues renders at
             L≥240 over white — invisible. Zones:
               white (avatar, name, @user — clean panel white)
               → blush→tint (tool cell, ink text on ≤ ~0.28 scene tint)
               → descent (text-free gutters: tool cell's empty right end +
                 the right-aligned 24H cell's empty left end)
               → full scene (score/status, .lb4-dk dark palette; ground
                 ≥ 0.9 by the score column, opaque under the score text,
                 art full ~1.5rem after the ground).
             Anchors: desktop right block = 31rem columns + 3 gaps + 1.25rem
             pad ⇒ tool cell starts at 100% − 34.5rem (its text ends near
             −28rem), score column at 100% − 19.25rem, score text from
             ≈ −16rem. Every stop sits inside ~42rem and positions stay
             monotonic, so a ~45rem row (768px viewport) keeps the whole
             ladder on-canvas — nothing clamps to 0 and murks the name the
             way the old 70rem-start mask did at tablet widths.
             Mobile: pilot truncates at 100% − 9.25rem (1rem pad + 7.5rem
             score cell + 0.75rem gap) and has no gutter — the ramp is still
             ≤ ~0.17 at the truncation anchor and the score rides a
             scene-hued halo (--lb-halo) instead of a solid ground. */
          .lb4-bleed {
            display: none;
          }
          html.light .lb4-plated .lb4-base {
            display: none;
          }
          html.light .lb4-plated .lb4-bleed {
            display: block;
            background: linear-gradient(
              90deg,
              rgb(var(--pa, 124 118 140) / 0) calc(100% - 13rem),
              rgb(var(--pa, 124 118 140) / 0.04) calc(100% - 11.75rem),
              rgb(var(--pa, 124 118 140) / 0.05) calc(100% - 10.9rem),
              rgb(var(--pb, 24 24 27) / 0.09) calc(100% - 10.15rem),
              rgb(var(--pb, 24 24 27) / 0.16) calc(100% - 9.4rem),
              rgb(var(--pb, 24 24 27) / 0.26) calc(100% - 8.7rem),
              rgb(var(--pb, 24 24 27) / 0.38) calc(100% - 8.05rem),
              rgb(var(--pb, 24 24 27) / 0.51) calc(100% - 7.45rem),
              rgb(var(--pb, 24 24 27) / 0.64) calc(100% - 6.85rem),
              rgb(var(--pb, 24 24 27) / 0.76) calc(100% - 6.3rem),
              rgb(var(--pb, 24 24 27) / 0.87) calc(100% - 5.75rem),
              rgb(var(--pb, 24 24 27) / 0.95) calc(100% - 5.2rem),
              rgb(var(--pb, 24 24 27)) calc(100% - 4.5rem)
            );
          }
          html.light .lb4-plated {
            --plate-mask: linear-gradient(
              90deg,
              transparent calc(100% - 12.35rem),
              rgb(0 0 0 / 0.04) calc(100% - 11.1rem),
              rgb(0 0 0 / 0.05) calc(100% - 10.25rem),
              rgb(0 0 0 / 0.09) calc(100% - 9.5rem),
              rgb(0 0 0 / 0.16) calc(100% - 8.75rem),
              rgb(0 0 0 / 0.26) calc(100% - 8.05rem),
              rgb(0 0 0 / 0.38) calc(100% - 7.4rem),
              rgb(0 0 0 / 0.51) calc(100% - 6.8rem),
              rgb(0 0 0 / 0.64) calc(100% - 6.2rem),
              rgb(0 0 0 / 0.76) calc(100% - 5.65rem),
              rgb(0 0 0 / 0.87) calc(100% - 5.1rem),
              rgb(0 0 0 / 0.95) calc(100% - 4.55rem),
              rgb(0 0 0) calc(100% - 3.85rem)
            );
          }
          @media (min-width: 768px) {
            html.light .lb4-plated .lb4-bleed {
              background: linear-gradient(
                90deg,
                rgb(var(--pa, 124 118 140) / 0) calc(100% - 42rem),
                rgb(var(--pa, 124 118 140) / 0.04) calc(100% - 38rem),
                rgb(var(--pa, 124 118 140) / 0.05) calc(100% - 35.5rem),
                rgb(var(--pb, 24 24 27) / 0.08) calc(100% - 33.5rem),
                rgb(var(--pb, 24 24 27) / 0.13) calc(100% - 31rem),
                rgb(var(--pb, 24 24 27) / 0.2) calc(100% - 29rem),
                rgb(var(--pb, 24 24 27) / 0.28) calc(100% - 27.5rem),
                rgb(var(--pb, 24 24 27) / 0.39) calc(100% - 26rem),
                rgb(var(--pb, 24 24 27) / 0.51) calc(100% - 24.5rem),
                rgb(var(--pb, 24 24 27) / 0.63) calc(100% - 23rem),
                rgb(var(--pb, 24 24 27) / 0.75) calc(100% - 21.5rem),
                rgb(var(--pb, 24 24 27) / 0.84) calc(100% - 20.25rem),
                rgb(var(--pb, 24 24 27) / 0.91) calc(100% - 19.25rem),
                rgb(var(--pb, 24 24 27) / 0.96) calc(100% - 18.25rem),
                rgb(var(--pb, 24 24 27) / 0.99) calc(100% - 17.25rem),
                rgb(var(--pb, 24 24 27)) calc(100% - 16.25rem)
              );
            }
            html.light .lb4-plated {
              --plate-mask: linear-gradient(
                90deg,
                transparent calc(100% - 40.5rem),
                rgb(0 0 0 / 0.04) calc(100% - 36.5rem),
                rgb(0 0 0 / 0.05) calc(100% - 34rem),
                rgb(0 0 0 / 0.08) calc(100% - 32rem),
                rgb(0 0 0 / 0.13) calc(100% - 29.5rem),
                rgb(0 0 0 / 0.2) calc(100% - 27.5rem),
                rgb(0 0 0 / 0.28) calc(100% - 26rem),
                rgb(0 0 0 / 0.39) calc(100% - 24.5rem),
                rgb(0 0 0 / 0.51) calc(100% - 23rem),
                rgb(0 0 0 / 0.63) calc(100% - 21.5rem),
                rgb(0 0 0 / 0.75) calc(100% - 20rem),
                rgb(0 0 0 / 0.84) calc(100% - 18.75rem),
                rgb(0 0 0 / 0.91) calc(100% - 17.75rem),
                rgb(0 0 0 / 0.96) calc(100% - 16.75rem),
                rgb(0 0 0 / 0.99) calc(100% - 15.75rem),
                rgb(0 0 0) calc(100% - 14.75rem)
              );
            }
          }

          /* Stragglers over the art: the 24H delta lands where the descent is
             still finishing (ground alpha ~0.63–0.91) and the status column
             sits on the art's full-strength right edge — both get a halo in
             the scene's own hue (reads as ambience, not smudge). The score
             gets the same treatment via the --lb-halo gate on its inline
             text-shadow at EVERY width: mobile because it has no gutter, and
             desktop because the art now rests near full strength under the
             score — bright scene features (cherry's moon) would otherwise
             sit right behind the neon digits. The tool % and @username
             captions keep their dim-caption role but need real ink on the
             blush/tint — zinc-600 was tuned for white. */
          html.light .lb4-plated .lb4-delta {
            text-shadow:
              0 1px 2px rgb(var(--pb, 9 10 13) / 0.95),
              0 0 10px rgb(var(--pb, 9 10 13) / 0.8);
          }
          html.light .lb4-plated .lb4-pct {
            color: rgb(var(--z300) / 0.8);
          }
          html.light .lb4-plated .lb4-cap {
            color: rgb(var(--z300) / 0.8);
          }
          html.light .lb4-plated {
            --lb-halo: 1;
          }

          /* Light rest for the art: 0.55 dimming was tuned for a fully dark
             board, and even 0.75 read as a grey veil that only lifted on
             hover. 0.85 keeps the scene saturated at rest — capped there
             (not 1) because the row's right edge must stay inside the dark
             row's own slope budget: dark shows art features at effective
             0.55 alpha, and past ~0.87 the same features in light exceed
             the bleed-verify slope probe's 1.6× ratio. Hover/focus still
             blooms to full — these outrank the utility classes on the
             wrapper, so restate the bloom for light. */
          html.light .lb4-plated .lb4-art {
            opacity: 0.85;
          }
          html.light .lb4-plated:hover .lb4-art,
          html.light .lb4-plated:focus-within .lb4-art {
            opacity: 1;
          }

          /* The showcase slab: full-bleed in both themes — the one wrapper
             that groups base/bleed/art/YOU/flash under a shared geometry +
             clip. */
          .lb4-slab {
            inset: 0;
          }

          /* Unplated rank-1 row treatment — subtle gold wash and left edge
             keyline so rank 1 holds its champion presence even without a
             plate. Static gradient only (no blur, no extra animation). */
          .lb4-rank1-surface {
            background: linear-gradient(
              90deg,
              rgb(var(--lb-gold) / 0.085),
              rgb(var(--lb-gold) / 0.02) 48%,
              transparent 78%
            );
            box-shadow: inset 2px 0 0 rgb(var(--lb-gold) / 0.65);
          }
          .lb4-rank1-surface:hover,
          .lb4-rank1-surface:focus-visible {
            background: linear-gradient(
              90deg,
              rgb(var(--lb-gold) / 0.13),
              rgb(var(--lb-gold) / 0.04) 48%,
              rgb(var(--lb-panel-edge) / 0.045) 78%
            );
          }

          /* CPU guard — freeze every infinite animation while the profile
             modal covers the arena (its backdrop blur would otherwise
             re-sample animating pixels every frame). */
          .lb4-freeze * {
            animation-play-state: paused !important;
          }

          @media (prefers-reduced-motion: reduce) {
            .lb4-reveal,
            .lb4-tick,
            .lb4-gain,
            .lb4-row-flash,
            .lb4-row-in,
            .lb4-live-dot {
              animation: none;
            }
            /* the stock tag swaps instantly — the crossfade is the only
               motion on that row */
            .lb4-stock-frame,
            .lb4-stock-rest,
            .lb4-stock-cta {
              transition: none;
            }
          }
        `}</style>
      </div>
    </>
  )
}

/* ================= self-ticking time read-outs ================= */
/* These own their 1s intervals so the clock only re-renders these leaf
   spans — previously the heartbeat re-rendered the entire arena (podium,
   all rows, stat bar) every single second. */

function CountdownSegment({ value, suffix }: { value: number; suffix: string }) {
  return (
    <span className="inline-flex items-baseline">
      <span key={value} className="lb4-tick" suppressHydrationWarning>
        {value.toString().padStart(2, '0')}
      </span>
      <span className="ml-0.5 font-mono text-[10px] font-medium leading-none text-zinc-400 sm:text-[11px]">
        {suffix}
      </span>
    </span>
  )
}

function CountdownSep({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`ml-1.5 mr-1 self-center font-mono text-[15px] leading-none text-zinc-400 lg:text-[16px] xl:ml-2 xl:mr-1.5 xl:text-[18px] ${className}`}
    >
      :
    </span>
  )
}

function SeasonCountdown({ state }: { state: SeasonState | null }) {
  // Active season counts down to its lock; intermission counts down to the
  // next launch. The tick that flips the phase runs every 15 minutes, so a
  // finished countdown briefly reads CLOSING / LAUNCHING until it lands.
  const target =
    state?.phase === 'active'
      ? state.current?.endsAt ?? null
      : state?.next?.startsAt ?? null

  const [countdown, setCountdown] = useState(() =>
    target ? countdownTo(target) : null
  )

  useEffect(() => {
    if (!target) {
      setCountdown(null)
      return
    }
    setCountdown(countdownTo(target))
    const id = setInterval(() => setCountdown(countdownTo(target)), 1000)
    return () => clearInterval(id)
  }, [target])

  const label = !state
    ? 'SEASON'
    : state.phase === 'active'
      ? `${state.current?.name ?? 'SEASON'} · ENDS IN`
      : state.next
        ? `NEXT SEASON IN`
        : `${state.current?.name ?? 'SEASON'} · STATUS`

  return (
    <>
      <div className={STAT_LABEL_CLS}>
        <IconHourglass size={STAT_ICON_SIZE} className="shrink-0 text-zinc-400" />
        {label}
      </div>
      {!state || !target ? (
        <div className={`${STAT_VALUE_CLS} text-rose-400`}>
          {state ? 'ENDED' : '——'}
        </div>
      ) : countdown?.ended ? (
        <div className={`${STAT_VALUE_CLS} text-amber-300`}>
          {state.phase === 'active' ? 'CLOSING' : 'LAUNCHING'}
        </div>
      ) : countdown ? (
        <div
          className={`${STAT_VALUE_CLS} flex flex-col items-center gap-y-1.5 text-zinc-50 lg:flex-row lg:items-baseline lg:justify-center`}
        >
          <span className="inline-flex items-baseline whitespace-nowrap">
            <CountdownSegment value={countdown.d} suffix="D" />
            <CountdownSep />
            <CountdownSegment value={countdown.h} suffix="H" />
          </span>
          <CountdownSep className="hidden lg:inline" />
          <span className="inline-flex items-baseline whitespace-nowrap">
            <CountdownSegment value={countdown.m} suffix="M" />
            <CountdownSep />
            <CountdownSegment value={countdown.s} suffix="S" />
          </span>
        </div>
      ) : null}
    </>
  )
}

/* ================= intermission banner ================= */

function IntermissionBanner({ state, delayMs = 220 }: { state: SeasonState; delayMs?: number }) {
  const startsAt = state.next ? new Date(state.next.startsAt) : null
  return (
    <section className="lb4-reveal" style={{ ['--rv' as string]: `${delayMs}ms` }}>
      <div
        className="lb-panel flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-4"
        style={{ border: '1px solid rgb(var(--lb-gold) / 0.35)' }}
      >
        <div className="flex items-center gap-3">
          <IconTrophy size={15} className="shrink-0 text-[rgb(var(--lb-gold))]" />
          <div>
            <div
              className="text-[10px] font-semibold tracking-[0.4em]"
              style={{ color: 'rgb(var(--lb-gold))' }}
            >
              STANDINGS LOCKED
            </div>
            <p className="mt-1 text-[10px] tracking-[0.2em] text-zinc-500">
              {state.current?.name ?? 'SEASON'} final results. Activity still counts
              toward all-time — season scores reset at launch.
            </p>
          </div>
        </div>
        {state.next && startsAt && (
          <div className="text-right">
            <div className="text-[9px] tracking-[0.35em] text-zinc-500">
              {state.next.name} DEPLOYS
            </div>
            <div className="mt-1 text-xs text-zinc-50 [font-family:var(--font-pixel)]">
              {startsAt
                .toLocaleDateString('en-US', {
                  month: 'short',
                  day: '2-digit',
                  timeZone: 'UTC'
                })
                .toUpperCase()}{' '}
              UTC
            </div>
          </div>
        )}
      </div>
    </section>
  )
}

/* ================= stat bar ================= */

function StatBar({
  totalPlayers,
  activePlayers,
  topScore,
  leaderName,
  season
}: {
  totalPlayers: number
  activePlayers: number
  topScore: number
  leaderName: string | null
  season: SeasonState | null
}) {
  const divCls = (i: number) => {
    if (i === 0) return ''
    if (i === 1) return 'border-l border-[rgb(var(--lb-panel-edge)/0.08)]'
    if (i === 2)
      return 'border-t border-[rgb(var(--lb-panel-edge)/0.08)] md:border-t-0 md:border-l'
    return 'border-t border-l border-[rgb(var(--lb-panel-edge)/0.08)] md:border-t-0'
  }

  return (
    <div className={`lb-panel ${STAT_BAR_GRID_CLS}`}>
      {/* players */}
      <div className={`${STAT_CELL_CLS} ${divCls(0)}`}>
        <div className={STAT_LABEL_CLS}>
          <IconUsers size={STAT_ICON_SIZE} className="shrink-0 text-zinc-400" />
          PLAYERS
        </div>
        <div className={`${STAT_VALUE_CLS} text-zinc-50`}>
          <AnimatedCounter value={totalPlayers} duration={1100} formatter={(v) => formatNumber(Math.round(v))} />
        </div>
      </div>

      {/* online */}
      <div className={`${STAT_CELL_CLS} ${divCls(1)}`}>
        <div className={STAT_LABEL_CLS}>
          <IconPulse size={STAT_ICON_SIZE} className="shrink-0 text-zinc-400" />
          PLAYING NOW
        </div>
        <div className={`${STAT_VALUE_CLS} flex items-center justify-center gap-2.5 text-zinc-50`}>
          <AnimatedCounter value={activePlayers} duration={1100} formatter={(v) => formatNumber(Math.round(v))} />
          <span className="lb4-live-dot h-2 w-2 shrink-0 rounded-full" />
        </div>
      </div>

      {/* top score — gold, with the holder's callsign */}
      <div className={`${STAT_CELL_CLS} ${divCls(2)}`}>
        <div className={STAT_LABEL_CLS}>
          <IconTrophy size={STAT_ICON_SIZE} className="shrink-0 text-[rgb(var(--lb-gold)/0.85)]" />
          TOP SCORE
        </div>
        <div
          className={STAT_VALUE_CLS}
          style={{
            color: 'rgb(var(--lb-score))',
            textShadow: '0 0 14px rgb(var(--lb-score) / calc(0.4 * var(--lb-glow, 1)))'
          }}
        >
          <AnimatedCounter value={topScore} duration={1100} formatter={(v) => formatCompact(Math.round(v))} />
        </div>
        {leaderName && (
          <div className={`${STAT_HINT_CLS} truncate`}>
            held by <span className="text-zinc-200">@{leaderName}</span>
          </div>
        )}
      </div>

      {/* season countdown — self-ticking */}
      <div className={`${STAT_CELL_CLS} ${divCls(3)}`}>
        <SeasonCountdown state={season} />
      </div>
    </div>
  )
}

/* ================= standings table ================= */

const ROW_GRID =
  'grid grid-cols-[3.6rem_minmax(0,1fr)_auto] md:grid-cols-[5.25rem_minmax(0,1fr)_8.5rem_5.5rem_12rem_6.5rem] items-center gap-2 md:gap-3 px-3.5 md:px-5'

function HeaderRow() {
  return (
    <div
      className={`${ROW_GRID} border-b border-[rgb(var(--lb-panel-edge)/0.08)] py-3 text-[10px] md:text-[9px] tracking-[0.35em] text-zinc-400`}
    >
      <div>RANK</div>
      <div>PLAYER</div>
      <div className="hidden md:block">TOP TOOL</div>
      <div className="hidden text-right md:block">24H</div>
      <div className="text-right text-zinc-300">SCORE</div>
      <div className="hidden text-right md:block">STATUS</div>
    </div>
  )
}

function MovementChip({ user }: { user: LeaderRow }) {
  if (user.rankDelta > 0) {
    return (
      <span
        className="flex items-center gap-0.5 text-[9px] font-semibold tabular-nums"
        style={{ color: 'rgb(var(--lb-up))' }}
        title={`Climbed ${user.rankDelta} place${user.rankDelta === 1 ? '' : 's'}`}
      >
        <MoveGlyph dir="up" size={7} />
        {user.rankDelta}
      </span>
    )
  }
  if (user.rankDelta < 0) {
    return (
      <span
        className="flex items-center gap-0.5 text-[9px] font-semibold tabular-nums"
        style={{ color: 'rgb(var(--lb-down))' }}
        title={`Dropped ${-user.rankDelta} place${user.rankDelta === -1 ? '' : 's'}`}
      >
        <MoveGlyph dir="down" size={7} />
        {-user.rankDelta}
      </span>
    )
  }
  if (user.isNew) {
    return (
      <span
        className="text-[8px] font-semibold tracking-[0.18em]"
        style={{ color: 'rgb(var(--lb-gold))' }}
        title="New to the board"
      >
        NEW
      </span>
    )
  }
  return <span className="text-[9px] text-zinc-800">—</span>
}

function Row({
  user,
  index,
  topScore,
  isYou,
  flash,
  showMovement,
  onSelect,
  setRef
}: {
  user: LeaderRow
  index: number
  topScore: number
  isYou: boolean
  flash: ScoreFlash | null
  /** Global climb/drop. Off on a camp cut, where the rank was renumbered. */
  showMovement: boolean
  onSelect: (u: LeaderRow) => void
  setRef: (id: number, el: HTMLLIElement | null) => void
}) {
  const medal = medalFor(user.rank)
  const isPodium = medal !== null
  const isChampion = user.rank === 1
  const topTool = user.topTools?.[0]
  const pct = topScore > 0 ? Math.max(2, Math.round((user.score / topScore) * 100)) : 0
  const plated = Boolean(user.plate)
  // Stock row: your own unplated row. It is pixel-identical to every other
  // plain row — no wash, no rail (the 2px rail is the bag's EQUIPPED mark,
  // and nothing is mounted here). The absence itself is what gets marked:
  // a dashed vacancy frame and a STOCK tag, rendered as siblings of the row
  // button below. You still find yourself via text (accent name, YOU tag)
  // and the sticky YouBar.
  const stock = isYou && !plated
  // Per-plate hues driving the light-mode runway dissolve: --pa (signature
  // accent) opens the ramp as a pastel blush, --pb (deep scene hue) carries
  // the descent into the art. image-kind renders carry neither in the
  // catalog and unknown/retired ids resolve to null — both fall back to
  // neutrals so the gradient stays valid.
  const plateDef = user.plate ? getPlate(user.plate) : null
  const plateBleed =
    plateDef?.render.kind === 'css' ? plateDef.render.bleed : '24 24 27'
  const plateAccent =
    plateDef?.render.kind === 'css' ? plateDef.render.accent : '124 118 140'

  return (
    <li
      ref={(el) => setRef(user.userId, el)}
      data-offstage=""
      data-podium={isPodium ? user.rank : undefined}
      className={`lb4-row-in relative border-b border-[rgb(var(--lb-panel-edge)/0.05)] last:border-b-0 ${
        plated ? 'lb4-plated' : ''
      } ${stock ? 'lb4-stock' : ''} ${flash ? 'lb4-row-flash' : ''}`}
      style={{
        ['--rd' as string]: `${Math.min(index, 12) * 34}ms`,
        ['--pb' as string]: plated ? plateBleed : undefined,
        ['--pa' as string]: plated ? plateAccent : undefined
      }}
    >
      {/* Row geometry: ranks 4+ stay at py-4 + h-9 avatar (~68px); ranks
          1-3 step up to ~1.5x (~106px on desktop, ~92px on mobile) with
          podium regalia and plate art filling the full height. */}
      <button
        type="button"
        onClick={() => onSelect(user)}
        aria-label={`Open profile — @${user.username}, rank ${user.rank}`}
        className={`${ROW_GRID} group relative w-full ${
          isPodium ? 'py-5 md:py-6' : 'py-4'
        } text-left transition-colors focus-visible:outline-none ${
          plated
            ? ''
            : isChampion && !stock
              ? 'lb4-rank1-surface'
              : 'hover:bg-[rgb(var(--lb-panel-edge)/0.045)] focus-visible:bg-[rgb(var(--lb-panel-edge)/0.045)]'
        }`}
      >
        {user.plate && (
          /* Showcase slab — the one wrapper that owns the plated
             presentation, so every layer below (base/bleed, art, YOU
             jewelry, flash) shares its geometry and clip. Full-bleed in
             both themes (.lb4-slab: inset 0). Dark mode: the nameplate IS
             the row, edge to edge, over the opaque dark base. Light mode:
             the runway dissolve — the neutral base hides, the identity
             zone stays pure panel white, and the .lb4-bleed gradient
             carries one eased descent through an accent blush (--pa) into
             the deep scene hue (--pb) while the art emerges through the
             same interval; no neutral gray, no hard seam, no flat band. */
          <div aria-hidden className="lb4-slab absolute overflow-hidden">
            {/* Nameplate surface — plate art is authored against the dark
                arena panel, so in dark mode it always paints over an opaque
                dark base (same treatment as the shop preview). Light mode
                hides it (.lb4-base): a neutral black under-layer is exactly
                what made the old transition read as gray smog — the bleed
                layer below is the light-mode ground instead. */}
            <div className="lb4-base absolute inset-0" style={{ background: 'rgb(9 10 13)' }} />
            {/* Runway ramp — light mode only. One gradient, two hues: the
                accent blush opens at low alpha (ink text stays readable on
                the pastel), hands off to the deep scene hue while still
                translucent, and reaches full depth only at the score
                column — the art's mask rises through the same interval so
                the descent always shows scene texture. Cells past the
                descent (.lb4-dk) re-pin their palette vars to dark-theme
                values. */}
            <div className="lb4-bleed absolute inset-0" />
            {/* the art rests dimmed (a page of 25 plated rows must stay
                scannable) and blooms to full strength on hover/focus — the
                single hover effect on a plated row, so no gray veil ever
                crosses the artwork. Dark rests at 0.55 (full-dark board);
                light rests at 0.85 (.lb4-art) — near-full saturation
                without the mouse, and the sliver of bleed hue blending
                through is in the art's own color family. PlateLayer clips
                itself, so the score-gain pop can still float past the
                row's top edge; lives inside the FLIP-measured <li>, so
                reordering carries it along. */}
            <div
              className="lb4-art absolute inset-0 opacity-[0.55] transition-opacity duration-300 group-hover:opacity-100 group-focus-visible:opacity-100"
            >
              <PlateLayer plateId={user.plate} />
            </div>
            {isYou && (
              <>
                {/* the YOU marker stays OFF the art: an accent keyline plus
                    a short wash over the left identity zone (dark panel in
                    dark mode, the white half in light), replacing the
                    full-row accent wash that muddied the plate colors. The
                    2px rail is the bag's EQUIPPED mark, so here it reads as
                    "mounted" — the unplated (stock) YOU row wears no rail
                    and no wash, only the dashed vacancy frame. */}
                <div
                  className="pointer-events-none absolute inset-y-0 left-0 w-36 max-w-[45%]"
                  style={{
                    background:
                      'linear-gradient(90deg, rgb(var(--accent-rgb) / 0.13), transparent)'
                  }}
                />
                <div
                  className="pointer-events-none absolute inset-y-0 left-0 w-[2px]"
                  style={{ background: 'rgb(var(--accent-rgb))' }}
                />
              </>
            )}
            {/* score-flash repainted above the plate (the li background
                sits underneath the opaque nameplate surface) */}
            {flash && <div className="lb4-row-flash pointer-events-none absolute inset-0" />}
          </div>
        )}

        {/* rank + movement */}
        <div className={`relative flex items-center ${isPodium ? 'gap-1 md:gap-2' : 'gap-2'}`}>
          {medal ? (
            <span
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center text-[13px] md:h-12 md:w-12 md:text-[17px] [font-family:var(--font-pixel)]"
              style={{
                color: medal.fg,
                border: `1px solid ${medalA(medal.rgb, 0.5)}`,
                background: medalA(medal.rgb, 0.08),
                textShadow: `0 0 10px ${medalGlow(medal.rgb, 0.55)}`
              }}
            >
              {user.rank}
            </span>
          ) : (
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center text-[11px] tabular-nums text-zinc-500 [font-family:var(--font-pixel)] md:w-12">
              {user.rank}
            </span>
          )}
          {showMovement && <MovementChip user={user} />}
        </div>

        {/* pilot — top three wear rank regalia; companies (tier TEAM) get
            the square avatar. The stock row reserves trailing space for the
            STOCK / GET A PLATE tag (right-aligned to this cell on md+) so a
            truncating name never runs under it. */}
        <div
          className={`relative flex min-w-0 items-center ${isPodium ? 'gap-2.5 md:gap-4' : 'gap-3'}${
            stock ? ' md:pr-24' : ''
          }`}
        >
          <RankAvatar user={user} size={isPodium ? 'podium' : 'default'} />
          {isPodium ? (
            <span className="flex min-w-0 flex-col justify-center">
              <span className="flex min-w-0 items-center gap-1.5 md:gap-2">
                <span
                  className="truncate font-display text-[14px] font-semibold tracking-tight md:text-[19px]"
                  style={{ color: isYou ? 'rgb(var(--accent-rgb))' : 'rgb(var(--z50))' }}
                >
                  {user.display_name || `@${user.username}`}
                </span>
                {isProTier(user.tier) && (
                  <span className="hidden shrink-0 md:inline-flex">
                    <VerifiedBadge size={16} />
                  </span>
                )}
                {user.team && (
                  <span className="hidden shrink-0 md:inline-flex">
                    <TeamMiniLogo team={user.team} size={16} />
                  </span>
                )}
                {isYou && (
                  <span className="shrink-0 text-[9px] tracking-[0.25em] text-accent">YOU</span>
                )}
              </span>
              <span className="mt-0.5 flex min-w-0 items-center gap-1.5">
                <span className="lb4-cap truncate text-[10px] text-zinc-500 md:text-[11px]">
                  @{user.username}
                </span>
                {isProTier(user.tier) && (
                  <span className="inline-flex shrink-0 md:hidden">
                    <VerifiedBadge size={12} />
                  </span>
                )}
                {user.team && (
                  <span className="inline-flex shrink-0 md:hidden">
                    <TeamMiniLogo team={user.team} size={12} />
                  </span>
                )}
              </span>
            </span>
          ) : (
            <span className="flex min-w-0 items-center gap-2">
              <span
                className="truncate font-display text-[13px] font-medium tracking-tight"
                style={{ color: isYou ? 'rgb(var(--accent-rgb))' : 'rgb(var(--z100))' }}
              >
                {user.display_name || `@${user.username}`}
              </span>
              {isProTier(user.tier) && <VerifiedBadge size={14} />}
              {user.team && <TeamMiniLogo team={user.team} size={14} />}
              <span className="lb4-cap hidden shrink-0 text-[10px] text-zinc-600 lg:inline">
                @{user.username}
              </span>
              {isYou && (
                <span className="shrink-0 text-[8px] tracking-[0.25em] text-accent">YOU</span>
              )}
            </span>
          )}
        </div>

        {/* top tool — deliberately NOT .lb4-dk. In a light-plated row this
            cell sits on the runway's opening tint (scene hue ≤ ~0.28 under
            its text) and renders ink text exactly like a non-plated light
            row — that's what buys the dissolve ~9rem of extra runway
            before any cell demands a dark ground. Dark mode is unaffected:
            the .lb4-dk pins only exist under html.light. */}
        <div className="relative hidden min-w-0 items-center gap-2 md:flex">
          {topTool ? (
            <>
              <ToolIcon
                name={topTool.name}
                size={isPodium ? 15 : 13}
                className="shrink-0 text-zinc-400"
              />
              <span
                className={
                  isPodium ? 'truncate text-[13px] text-zinc-200' : 'truncate text-xs text-zinc-300'
                }
              >
                {topTool.name}
              </span>
              <span
                className={`lb4-pct shrink-0 tabular-nums ${
                  isPodium ? 'text-[10px] text-zinc-500' : 'text-[9px] text-zinc-600'
                }`}
              >
                {topTool.percent}%
              </span>
            </>
          ) : (
            <span className="text-zinc-800">—</span>
          )}
        </div>

        {/* 24h gain — first dark-palette cell; its right-aligned span sits
            where the runway's descent is finishing (ground alpha ~0.8–1),
            so the delta gets a scene-hued halo (.lb4-delta) to hold it
            against whatever the art paints beneath. */}
        <div
          className={`lb4-dk relative hidden text-right tabular-nums md:block ${
            isPodium ? 'text-xs' : 'text-[11px]'
          }`}
        >
          {user.todayScore > 0 ? (
            <span className="lb4-delta" style={{ color: 'rgb(var(--lb-delta))' }}>
              +{formatCompact(user.todayScore)}
            </span>
          ) : (
            <span className="text-zinc-700">·</span>
          )}
        </div>

        {/* SCORE — the main thing. The mobile min-width pins the auto column
            (and with it the bleed-side edge of the 1fr pilot column) so a
            short score can't let a long name stretch under the full-strength
            bleed; 7.5rem seats a 9-glyph pixel-font score ("9,999,999"). */}
        <div className="lb4-dk relative min-w-[7.5rem] text-right md:min-w-0">
          {flash && (
            <span
              key={flash.stamp}
              className="lb4-gain absolute -top-3 right-0 text-[9px] font-semibold tabular-nums"
              style={{
                ['--gain-rot' as string]: `${flash.tilt}deg`,
                color: 'rgb(var(--lb-gold-hi))',
                textShadow: '0 0 8px rgb(var(--lb-gold) / 0.55)'
              }}
            >
              +{formatCompact(flash.amount)}
            </span>
          )}
          <div
            className={`${
              isPodium ? 'text-[14px] md:text-[19px]' : 'text-[13px]'
            } leading-none tabular-nums [font-family:var(--font-pixel)]`}
            style={{
              color: 'rgb(var(--lb-score))',
              // --lb-halo (0 everywhere except light-plated rows) gates a
              // scene-hued dark halo — same recipe as .lb4-delta: mobile
              // because the score lands while the ground is still
              // translucent, desktop because near-full-strength art (e.g.
              // cherry's moon) can be bright right behind the neon digits.
              textShadow: medal
                ? '0 0 12px rgb(var(--lb-score) / calc(0.4 * var(--lb-glow, 1))), 0 1px 2px rgb(var(--pb, 9 10 13) / calc(0.95 * var(--lb-halo, 0))), 0 0 10px rgb(var(--pb, 9 10 13) / calc(0.8 * var(--lb-halo, 0)))'
                : '0 0 10px rgb(var(--lb-score) / calc(0.22 * var(--lb-glow, 1))), 0 1px 2px rgb(var(--pb, 9 10 13) / calc(0.95 * var(--lb-halo, 0))), 0 0 10px rgb(var(--pb, 9 10 13) / calc(0.8 * var(--lb-halo, 0)))'
            }}
          >
            {formatNumber(user.score)}
          </div>
          <div
            className={`${
              isPodium ? 'mt-2 h-1' : 'mt-1.5 h-0.5'
            } overflow-hidden rounded-full bg-[rgb(var(--lb-panel-edge)/0.07)]`}
          >
            <div
              className="ml-auto h-full rounded-full"
              style={{
                width: `${pct}%`,
                background: medal
                  ? `linear-gradient(90deg, ${medalA(medal.rgb, 0.4)}, ${medal.fg})`
                  : 'linear-gradient(90deg, rgb(var(--z700)), rgb(var(--z400)))'
              }}
            />
          </div>
        </div>

        {/* status */}
        <div
          className={`lb4-dk relative hidden items-center justify-end gap-1.5 tabular-nums md:flex ${
            isPodium ? 'text-[11px]' : 'text-[10px]'
          }`}
        >
          {user.isActive ? (
            <>
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{
                  background: 'rgb(var(--lb-up))',
                  boxShadow: '0 0 6px rgb(var(--lb-up) / 0.7)'
                }}
              />
              {/* .lb4-delta: same scene-hued halo as the 24H delta — the
                  status column sits over the art's right edge, the row's
                  brightest ground on scenes like koi */}
              <span className="lb4-delta" style={{ color: 'rgb(var(--lb-up))' }}>
                online
              </span>
            </>
          ) : (
            <>
              <span className="h-1.5 w-1.5 rounded-full bg-zinc-700" />
              <span className="lb4-delta text-zinc-600">{formatRelative(user.lastSeen)}</span>
            </>
          )}
        </div>
      </button>

      {stock && (
        <>
          {/* Vacancy frame — a hairline dashed inset, the universal "nothing
              here yet" (empty inventory slot, layout placeholder). Square
              corners, panel-edge ink so it renders dark-on-white in light
              mode. Shows at every width; the tag below is desktop-only. */}
          <div
            aria-hidden
            className="lb4-stock-frame pointer-events-none absolute inset-[5px_6px] border border-dashed border-[rgb(var(--lb-panel-edge)/0.10)]"
          />
          {/* STOCK tag — a SIBLING of the row <button> (a link can't nest in
              a button), laid on a ROW_GRID overlay so it right-aligns to the
              pilot cell without hardcoded rems. The overlay is click-through;
              only the link takes the pointer, so the row still opens the
              PlayerCard everywhere else. Two stacked spans crossfade
              (.lb4-stock rules): the dim □ STOCK caption at rest, GET A
              PLATE → in accent on hover / focus-within. The CTA span is the
              in-flow one so the link is sized to the wider label and nothing
              shifts on hover. */}
          <div className={`${ROW_GRID} pointer-events-none absolute inset-0`}>
            <Link
              href="/shop"
              aria-label="Get a nameplate for your row"
              className="pointer-events-auto relative col-start-2 hidden justify-self-end whitespace-nowrap text-[8px] uppercase tracking-[0.25em] [font-family:var(--font-data)] focus-visible:outline-none md:inline-flex"
            >
              <span className="lb4-stock-rest absolute inset-0 inline-flex items-center justify-end text-zinc-600">
                □ STOCK
              </span>
              <span className="lb4-stock-cta inline-flex items-center text-accent">
                GET A PLATE →
              </span>
            </Link>
          </div>
        </>
      )}
    </li>
  )
}

function SkeletonRow({ index }: { index: number }) {
  const isPodium = index < 3
  return (
    <li
      className="lb4-row-in border-b border-[rgb(var(--lb-panel-edge)/0.05)]"
      style={{ ['--rd' as string]: `${index * 50}ms` }}
    >
      {/* mirrors the live Row geometry (ranks 1-3 ~1.5x height, 4+ ~68px)
          so the table doesn't jump when data lands; shimmer blocks ride the
          panel-edge ink so they read on the white panel too */}
      <div className={`${ROW_GRID} animate-pulse ${isPodium ? 'py-5 md:py-6' : 'py-4'}`}>
        <span
          className={
            isPodium
              ? 'h-9 w-9 bg-[rgb(var(--lb-panel-edge)/0.05)] md:h-12 md:w-12'
              : 'h-8 w-8 bg-[rgb(var(--lb-panel-edge)/0.05)] md:w-12'
          }
        />
        <span className={`flex items-center ${isPodium ? 'gap-3 md:gap-4' : 'gap-3'}`}>
          <span
            className={`${
              isPodium ? 'h-11 w-11 md:h-[58px] md:w-[58px]' : 'h-9 w-9'
            } shrink-0 rounded-full bg-[rgb(var(--lb-panel-edge)/0.05)]`}
          />
          <span
            className={
              isPodium
                ? 'h-4 w-36 rounded bg-[rgb(var(--lb-panel-edge)/0.05)]'
                : 'h-3 w-32 rounded bg-[rgb(var(--lb-panel-edge)/0.05)]'
            }
          />
        </span>
        <span className="hidden h-3 w-20 rounded bg-[rgb(var(--lb-panel-edge)/0.04)] md:block" />
        <span className="hidden h-3 w-10 justify-self-end rounded bg-[rgb(var(--lb-panel-edge)/0.04)] md:block" />
        <span
          className={`${
            isPodium ? 'h-4 w-28 md:h-5 md:w-36' : 'h-3.5 w-24'
          } justify-self-end rounded bg-[rgb(var(--lb-panel-edge)/0.06)]`}
        />
        <span className="hidden h-3 w-14 justify-self-end rounded bg-[rgb(var(--lb-panel-edge)/0.04)] md:block" />
      </div>
    </li>
  )
}

/* ================= sticky YOU bar ================= */

function YouBar({
  me,
  chase,
  showMovement,
  onSelect
}: {
  me: LeaderRow
  chase: ChaseInfo | null
  showMovement: boolean
  onSelect: (u: LeaderRow) => void
}) {
  const medal = medalFor(me.rank)

  return (
    <button
      type="button"
      onClick={() => onSelect(me)}
      aria-label="Open your profile card"
      // Near-opaque, no blur (same as AiDock): a blurred sticky bar
      // re-samples whatever scrolls under it every frame.
      className="block w-full text-left"
      style={{
        // A docked HUD strip of your own row, on a translucent arena panel.
        // It keeps the flat accent wash and 2px rail even though the table
        // row itself is now stock (plain — no wash, no rail): the bar is
        // wayfinding chrome, not a row, so the accent lives here and in the
        // row's text (name, YOU tag), never in row paint.
        background:
          'linear-gradient(0deg, rgb(var(--accent-rgb) / 0.045), rgb(var(--accent-rgb) / 0.045)), rgb(var(--lb-panel-bg) / 0.95)',
        border: '1px solid rgb(var(--accent-rgb) / 0.18)',
        boxShadow: 'inset 2px 0 0 rgb(var(--accent-rgb)), 0 16px 36px -20px rgb(0 0 0 / 0.5)'
      }}
    >
      <div className="flex items-center gap-3 px-4 py-3 md:gap-4 md:px-5">
        {/* rank + movement — the table's badge, chip only when they moved */}
        <div className="flex shrink-0 items-center gap-2">
          {medal ? (
            <span
              className="inline-flex h-8 w-8 items-center justify-center text-[11px] [font-family:var(--font-pixel)]"
              style={{
                color: medal.fg,
                border: `1px solid ${medalA(medal.rgb, 0.5)}`,
                background: medalA(medal.rgb, 0.08),
                textShadow: `0 0 10px ${medalGlow(medal.rgb, 0.55)}`
              }}
            >
              {me.rank}
            </span>
          ) : (
            <span className="inline-flex h-8 w-8 items-center justify-center text-[11px] tabular-nums text-zinc-500 [font-family:var(--font-pixel)]">
              {me.rank}
            </span>
          )}
          {showMovement && (me.rankDelta !== 0 || me.isNew) && <MovementChip user={me} />}
        </div>

        <RankAvatar user={me} />

        {/* identity + the one competitive fact: lead when #1, chase otherwise */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate font-display text-[13px] font-medium tracking-tight text-accent">
              {me.display_name || `@${me.username}`}
            </span>
            <span
              className="shrink-0 px-1.5 py-[3px] text-[8px] leading-none tracking-[0.25em] text-accent"
              style={{
                border: '1px solid rgb(var(--accent-rgb) / 0.4)',
                background: 'rgb(var(--accent-rgb) / 0.08)'
              }}
            >
              YOU
            </span>
          </div>
          {chase && (
            <div className="mt-1 truncate text-[11px] tabular-nums text-zinc-500">
              {me.rank === 1 ? (
                <>
                  <span className="text-zinc-300">+{formatNumber(chase.gap)}</span> @
                  {chase.username}
                </>
              ) : (
                <>
                  <span className="text-zinc-300">{formatNumber(chase.gap)}</span> to @
                  {chase.username}
                </>
              )}
            </div>
          )}
        </div>

        {/* today delta + score — the table's 24H and SCORE columns, docked */}
        <div className="flex shrink-0 items-baseline gap-3">
          {me.todayScore > 0 && (
            <span className="text-[11px] tabular-nums" style={{ color: 'rgb(var(--lb-delta))' }}>
              +{formatCompact(me.todayScore)}
            </span>
          )}
          <span
            className="text-[15px] leading-none tabular-nums [font-family:var(--font-pixel)]"
            style={{
              color: 'rgb(var(--lb-score))',
              textShadow: '0 0 10px rgb(var(--lb-score) / calc(0.22 * var(--lb-glow, 1)))'
            }}
          >
            {formatNumber(me.score)}
          </span>
        </div>
      </div>
    </button>
  )
}

/* ================= cut dock ================= */
/* The viewer is on the full board, but outside this cut: their #1 tool
   is a different machine, or they rank under another country (or none).
   The ranked YOU bar would invent a place here. The camp reason wins
   when both filters miss. */

function CutNote({ cut, me }: { cut: StandingsCut; me: LeaderRow }) {
  const { openSettings } = useSettingsModal()
  const tool = primaryToolName(me)
  let note: ReactNode
  if (cut.camp && tool !== cut.camp) {
    note = tool ? `YOUR MACHINE IS ${tool.toUpperCase()}` : 'NO MACHINE ON YOUR ROW'
  } else if (cut.country && me.country !== cut.country) {
    note = me.country ? (
      `YOU RANK ON THE ${countryLabel(me.country)} BOARD`
    ) : (
      <button
        type="button"
        onClick={() => openSettings('profile')}
        className="tracking-[0.22em] text-zinc-400 transition-colors hover:text-[rgb(var(--accent-rgb))]"
      >
        {"YOU'RE NOT ON A COUNTRY BOARD →"}
      </button>
    )
  } else {
    return null
  }
  return (
    <div
      className="px-4 py-3 text-[10px] tracking-[0.22em] text-zinc-400 md:px-5"
      style={{
        background:
          'linear-gradient(0deg, rgb(var(--accent-rgb) / 0.045), rgb(var(--accent-rgb) / 0.045)), rgb(var(--lb-panel-bg) / 0.95)',
        border: '1px solid rgb(var(--accent-rgb) / 0.18)',
        boxShadow: 'inset 2px 0 0 rgb(var(--accent-rgb)), 0 16px 36px -20px rgb(0 0 0 / 0.5)'
      }}
    >
      {note}
    </div>
  )
}

/* ================= search + pagination ================= */

function SearchBar({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="bb-seg bb-search">
      <span className="bb-search-icon">
        <IconSearch size={11} />
      </span>
      <input
        type="text"
        placeholder="hunt a player…"
        aria-label="Search players"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="bb-search-input"
      />
      {value && (
        <button type="button" onClick={() => onChange('')} className="bb-segbtn">
          CLEAR
        </button>
      )}
    </div>
  )
}

function Pagination({
  page,
  totalPages,
  onPage
}: {
  page: number
  totalPages: number
  onPage: (p: number) => void
}) {
  if (totalPages <= 1) return null

  const pages: (number | '…')[] = []
  const window = 2
  const start = Math.max(2, page - window)
  const end = Math.min(totalPages - 1, page + window)

  pages.push(1)
  if (start > 2) pages.push('…')
  for (let i = start; i <= end; i++) pages.push(i)
  if (end < totalPages - 1) pages.push('…')
  if (totalPages > 1) pages.push(totalPages)

  const baseBtn =
    'lb-inset flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] tracking-[0.15em] tabular-nums transition-colors'
  const idleBtn = 'text-zinc-400 hover:text-zinc-100'
  const disabledBtn = 'text-zinc-700 cursor-not-allowed opacity-50'

  const atFirst = page === 1
  const atLast = page === totalPages

  return (
    <nav
      aria-label="Standings pagination"
      className="mt-4 flex flex-wrap items-center justify-center gap-1.5"
    >
      <button
        type="button"
        onClick={() => !atFirst && onPage(page - 1)}
        disabled={atFirst}
        className={`${baseBtn} ${atFirst ? disabledBtn : idleBtn}`}
      >
        <IconChevronLeft size={11} />
        PREV
      </button>

      {pages.map((p, i) =>
        p === '…' ? (
          <span key={`gap-${i}`} className="hidden select-none px-1 text-[11px] text-zinc-700 sm:inline">
            …
          </span>
        ) : (
          <button
            key={p}
            type="button"
            onClick={() => onPage(p)}
            className={`hidden sm:flex ${baseBtn} ${p === page ? '' : idleBtn}`}
            style={
              p === page
                ? {
                    borderColor: 'rgb(var(--lb-gold) / 0.5)',
                    color: 'rgb(var(--lb-gold))',
                    background: 'rgb(var(--lb-gold) / 0.07)'
                  }
                : undefined
            }
            aria-current={p === page ? 'page' : undefined}
          >
            {p}
          </button>
        )
      )}

      <span className="lb-inset rounded-lg px-3 py-1.5 text-[11px] tracking-[0.15em] tabular-nums text-zinc-400 sm:hidden">
        PAGE {page} / {totalPages}
      </span>

      <button
        type="button"
        onClick={() => !atLast && onPage(page + 1)}
        disabled={atLast}
        className={`${baseBtn} ${atLast ? disabledBtn : idleBtn}`}
      >
        NEXT
        <IconChevronRight size={11} />
      </button>

      <span className="mx-1 hidden h-4 w-px bg-[rgb(var(--lb-panel-edge)/0.08)] sm:inline" />

      <button
        type="button"
        onClick={() => !atLast && onPage(totalPages)}
        disabled={atLast}
        className={`hidden sm:flex ${baseBtn} ${atLast ? disabledBtn : idleBtn}`}
        title={`Jump to page ${totalPages}`}
      >
        LAST
        <IconChevronsRight size={11} />
      </button>
    </nav>
  )
}
