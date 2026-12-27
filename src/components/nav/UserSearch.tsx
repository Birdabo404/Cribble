'use client'

// User search for the nav shell — the X-style "find people" box.
// One component, three skins matching the chrome it lives in:
//   chip   → button in the top bar, dropdown panel with the input inside
//            (`icon` is accepted as an alias from the nav-shell rename)
//   rail   → command-rail row, panel flies out to the right
//   drawer → mobile-drawer row, input + results expand in normal flow
//            (the 280px drawer can't host a floating ~320px panel)
// All variants share the debounced lookup, keyboard navigation
// (↑/↓/Enter), and the "/" shortcut. Results are plain links so
// cmd-click and middle-click keep working.

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { formatNumber } from '@/components/dashboard-v2/format'
import { Avatar } from '@/components/leaderboard/Avatar'
import { IconLock } from '@/components/leaderboard/icons'
import { NavIcon } from './NavIcon'
import { Keycap, NavRowContent, navIconButtonClass, navRowClass } from './navChrome'
import type { UserSearchResult } from '@/types/profile'

const DEBOUNCE_MS = 250

/** The top bar shows the search chip only where finding a person is the
 * page's job: your own profile, public profiles (/u/…) and the
 * leaderboard. Everywhere else the bar stays clean — the rail keeps its
 * always-on search row for the rest of the app. */
export function isUserSearchRoute(pathname: string): boolean {
  return (
    pathname === '/profile' ||
    pathname.startsWith('/u/') ||
    pathname === '/leaderboard' ||
    pathname.startsWith('/leaderboard/')
  )
}

type SearchPhase = 'idle' | 'searching' | 'done' | 'error'

/** Strip one leading "@" ("@birdabo" → "birdabo") and surrounding space so
 * both the fetch URL and the empty/searching prompts treat "@birdabo" and
 * "birdabo" identically, and a bare "@" stays idle. */
function normalizeSearchQuery(query: string): string {
  return query.trim().replace(/^@/, '').trim()
}

function useUserSearchQuery() {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<UserSearchResult[]>([])
  const [phase, setPhase] = useState<SearchPhase>('idle')
  const seq = useRef(0)

  useEffect(() => {
    const q = normalizeSearchQuery(query)
    const id = ++seq.current
    if (!q) {
      setResults([])
      setPhase('idle')
      return
    }

    const controller = new AbortController()
    setPhase('searching')
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/users/search?q=${encodeURIComponent(q)}`, {
          credentials: 'include',
          cache: 'no-store',
          signal: controller.signal
        })
        if (controller.signal.aborted || id !== seq.current) return
        if (!res.ok) throw new Error('search failed')
        const data = await res.json()
        if (controller.signal.aborted || id !== seq.current) return
        setResults(Array.isArray(data.users) ? (data.users as UserSearchResult[]) : [])
        setPhase('done')
      } catch (err) {
        // Aborted on a new keystroke, clear-to-empty, or unmount: never
        // overwrite the current phase with a cancelled request's error.
        if (controller.signal.aborted || (err as { name?: string } | null)?.name === 'AbortError') {
          return
        }
        if (id !== seq.current) return
        setResults([])
        setPhase('error')
      }
    }, DEBOUNCE_MS)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [query])

  return { query, setQuery, results, phase }
}

function PanelStatus({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-4 py-6 text-center text-[13px] text-ui-ink-3">
      {children}
    </div>
  )
}

function ResultRows({
  query,
  results,
  phase,
  activeIndex,
  onHover,
  onNavigate
}: {
  query: string
  results: UserSearchResult[]
  phase: SearchPhase
  activeIndex: number
  onHover: (index: number) => void
  onNavigate: () => void
}) {
  const q = normalizeSearchQuery(query)

  if (!q) return <PanelStatus>Search by handle or display name</PanelStatus>
  if (phase === 'error') return <PanelStatus>Search is unavailable right now</PanelStatus>
  if (results.length === 0) {
    return <PanelStatus>{phase === 'searching' ? 'Searching…' : 'No users found'}</PanelStatus>
  }

  return (
    <div className="max-h-[min(60vh,380px)] overflow-y-auto p-1.5">
      {results.map((user, i) => (
        <Link
          key={user.userId}
          href={`/u/${encodeURIComponent(user.username)}`}
          onClick={onNavigate}
          onMouseEnter={() => onHover(i)}
          className={`flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 ${
            i === activeIndex ? 'bg-ui-raised' : ''
          }`}
        >
          <Avatar
            src={user.profile_image}
            char={user.username[0]?.toUpperCase() ?? '?'}
            imgClassName="h-8 w-8 shrink-0 rounded-full object-cover"
            fallbackClassName="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-ui-line bg-ui-raised text-[12px] font-medium text-ui-ink-2"
          />
          <span className="min-w-0 flex-1 leading-[18px]">
            <span className="flex items-center gap-1.5">
              <span className="truncate text-[13px] font-medium text-ui-ink">
                {user.display_name}
              </span>
              {user.isPrivate && (
                <span className="shrink-0 text-ui-ink-3" title="Private account">
                  <IconLock size={10} />
                </span>
              )}
            </span>
            <span className="block truncate text-[12px] text-ui-ink-3">
              @{user.username}
            </span>
          </span>
          {user.score > 0 && (
            <span className="shrink-0 text-[12px] tabular-nums text-ui-ink-3">
              {formatNumber(user.score)}
            </span>
          )}
        </Link>
      ))}
    </div>
  )
}

export function UserSearch({
  variant,
  className = '',
  enabled = true
}: {
  variant: 'chip' | 'rail' | 'drawer' | 'icon'
  className?: string
  /** Lets host chrome that stays mounted while hidden (the mobile drawer
   * slides offscreen but never unmounts) park this instance: the panel
   * closes and the "/" shortcut ignores it. The getClientRects guard
   * can't catch that case — a translated-away element still has boxes. */
  enabled?: boolean
}) {
  const router = useRouter()
  const pathname = usePathname()
  const { query, setQuery, results, phase } = useUserSearchQuery()
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => setActiveIndex(0), [results])

  // Focus lives in an effect on `open`, never inside a setState updater
  // (StrictMode double-invokes updaters) or a rAF callback (which can fire
  // after the panel already closed again). Click and "/" both go through
  // setOpen(true), so both land focus here once the input is committed.
  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  // Navigation landed somewhere new — put the panel away.
  useEffect(() => {
    setOpen(false)
  }, [pathname])

  // Host chrome slid shut — close too, so a stale panel isn't sitting
  // open (with old results) when the chrome comes back.
  useEffect(() => {
    if (!enabled) setOpen(false)
  }, [enabled])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      // Fallback for Escape while focus sits outside rootRef; events inside
      // search are already handled on rootRef's onKeyDown below.
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault()
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  // "/" jumps to search, X-style. Several variants can be mounted at
  // once (top bar + rail + drawer); only the one actually rendered — and
  // not parked by its host — reacts.
  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      const root = rootRef.current
      if (!root || root.getClientRects().length === 0) return
      e.preventDefault()
      setOpen(true)
      // Already open: no [open] transition fires, so focus directly.
      if (open) inputRef.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled, open])

  const closeAfterNavigate = useCallback(() => {
    setOpen(false)
    inputRef.current?.blur()
  }, [])

  // Handle Escape on the root container (React onKeyDown bubbles to the root
  // div before native window listeners), never only on window: NavDrawer
  // registers its window Escape listener when the drawer opens — earlier than
  // a search opened afterwards — so handling on root stops propagation before
  // NavDrawer's listener can close the whole drawer. Focus returns to the
  // trigger like the other nav disclosures (AccountMenu).
  const onRootKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!open || e.key !== 'Escape') return
    e.preventDefault()
    e.stopPropagation()
    setOpen(false)
    triggerRef.current?.focus()
  }

  const onInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIndex((i) => Math.min(i + 1, Math.max(results.length - 1, 0)))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIndex((i) => Math.max(i - 1, 0))
    } else if (e.key === 'Enter') {
      const target = results[activeIndex]
      if (target) {
        e.preventDefault()
        closeAfterNavigate()
        router.push(`/u/${encodeURIComponent(target.username)}`)
      }
    }
  }

  const toggle = () => setOpen((v) => !v)

  const triggerProps = {
    type: 'button' as const,
    onClick: toggle,
    'aria-label': 'Search users',
    'aria-expanded': open
  }

  const panel = (
    <>
      <div className="flex items-center gap-2.5 border-b border-ui-line px-3.5">
        <span className="shrink-0 text-ui-ink-3">
          <NavIcon name="search" />
        </span>
        {/* 16px below md: anything smaller makes iOS zoom the page on focus */}
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setOpen(true)
          }}
          onKeyDown={onInputKeyDown}
          placeholder="Search users"
          spellCheck={false}
          autoComplete="off"
          aria-label="Search users"
          className="h-11 min-w-0 flex-1 bg-transparent text-[16px] text-ui-ink caret-ui-accent placeholder:text-ui-ink-3 focus:outline-none md:text-[13px]"
        />
      </div>
      <ResultRows
        query={query}
        results={results}
        phase={phase}
        activeIndex={activeIndex}
        onHover={setActiveIndex}
        onNavigate={closeAfterNavigate}
      />
    </>
  )

  // The drawer variant expands in normal flow (disclosure, not a floating
  // dialog): the input and result rows push the nav list down and scroll
  // with it, since a 280px slide-over has no room to anchor a flyout.
  if (variant === 'drawer') {
    return (
      <div ref={rootRef} onKeyDown={onRootKeyDown} className={className}>
        <button {...triggerProps} ref={triggerRef} className={navRowClass('drawer', open)}>
          <NavRowContent host="drawer" icon={<NavIcon name="search" />} label="Search" />
        </button>
        {open && (
          <div className="mx-2 mt-1 overflow-hidden rounded-lg border border-ui-line bg-ui-surface">
            {panel}
          </div>
        )}
      </div>
    )
  }

  const rail = variant === 'rail'
  return (
    <div ref={rootRef} onKeyDown={onRootKeyDown} className={`relative shrink-0 ${className}`}>
      <button
        {...triggerProps}
        ref={triggerRef}
        aria-haspopup="dialog"
        title={rail ? undefined : 'Search · /'}
        className={rail ? navRowClass('rail', open) : navIconButtonClass(open)}
      >
        {rail ? (
          <NavRowContent
            host="rail"
            icon={<NavIcon name="search" />}
            label="Search"
            trailing={<Keycap>/</Keycap>}
            tip="Search · /"
          />
        ) : (
          <NavIcon name="search" />
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Search users"
          data-side={rail ? 'right' : 'bottom'}
          className={`nav-pop absolute z-50 w-[320px] overflow-hidden rounded-xl ${
            rail
              ? 'left-full top-0 ml-2 origin-top-left'
              : 'right-0 top-full mt-2 origin-top-right'
          }`}
        >
          {panel}
        </div>
      )}
    </div>
  )
}
