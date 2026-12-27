'use client'

// Command rail — the left-hand navigation dock. Collapsed it is a 64px
// icon strip; expanded it grows to 232px with labels sliding in. The width
// lives in a CSS variable flipped by data-nav-exp on <html>, so the rail
// and the page inset animate from the same source and can never drift.
//
// Every row shares one skeleton (NavRowContent): a constant 48px icon column
// plus a clipped label area. Icons never move during the expand/collapse;
// labels fade/slide inside the clip. Collapsed rows grow a tooltip flyout
// (hidden via CSS while expanded).
//
// Top to bottom: who you are and what you reach for (account, search,
// notifications), where you can go (NAV_ITEMS), and how the app behaves
// (sync, sound, settings, theme, collapse).

import { useEffect, type MouseEvent } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { formatRelative } from '@/components/dashboard-v2/format'
import { AccountMenu } from '@/components/dashboard-v3/AccountMenu'
import { NotificationBell } from '@/components/dashboard-v3/NotificationBell'
import { LiquidMark } from '@/components/brand/LiquidMark'
import { ThemeToggle } from '@/components/ThemeToggle'
import { NavIcon } from './NavIcon'
import { NavAudioToggle, NavSettingsButton } from './NavQuickControls'
import { connectionMeta, useNavStatus, type NavStatus } from './NavStatusContext'
import { useNavPrefs } from './NavPrefsContext'
import { Keycap, NAV_FOCUS, NavRowContent, NavWordmark, navRowClass } from './navChrome'
import { isNavItemActive, visibleNavItems, type NavItemDef } from './navItems'
import { UserSearch } from './UserSearch'
import type { NavUserState } from './useNavUser'

function SyncRow({ status }: { status: NavStatus }) {
  const meta = connectionMeta(status.connection)
  return (
    <button
      type="button"
      onClick={status.onSync}
      disabled={status.syncing}
      className={`${navRowClass('rail')} disabled:opacity-60`}
      aria-label={`Sync now (${meta.label.toLowerCase()})`}
    >
      <NavRowContent
        host="rail"
        icon={
          <>
            <NavIcon
              name="sync"
              className={`h-4 w-4 ${status.syncing ? 'animate-spin' : ''}`}
            />
            {/* dot only while the extension link is live — an always-on status
                dot reads as an unexplained alert */}
            {status.connection === 'online' && (
              <span className="absolute right-3 top-0 h-1.5 w-1.5 rounded-full bg-ui-ok" />
            )}
          </>
        }
        label={status.syncing ? 'Syncing…' : 'Sync'}
        trailing={
          <span className="text-[11px] font-normal tabular-nums text-ui-ink-3">
            {formatRelative(status.lastSync)}
          </span>
        }
        tip={`Sync · ${meta.label}`}
      />
    </button>
  )
}

export function NavRail({
  navUser,
  markStill = false
}: {
  navUser: NavUserState
  /** True while the rail is CSS-hidden (below md) — the wordmark renders
      its static image instead of holding a live WebGL shader offscreen. */
  markStill?: boolean
}) {
  const prefs = useNavPrefs()
  const pathname = usePathname() ?? ''
  const status = useNavStatus()
  const expanded = prefs?.expanded ?? false
  const signedOut = navUser.loaded && !navUser.user
  const toggleLabel = expanded ? 'Collapse navigation' : 'Expand navigation'

  // "[" toggles the rail, Linear/Slack style. Ignored while typing.
  useEffect(() => {
    if (!prefs) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '[' || e.metaKey || e.ctrlKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      prefs.toggleExpanded()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [prefs])

  // Any click on rail chrome that isn't a control toggles the width — the
  // whole surface is the expand/collapse affordance. The panels that fly out
  // of the rail are its DOM children, so clicks inside them don't count.
  const onRailClick = (e: MouseEvent) => {
    const target = e.target as HTMLElement
    if (target.closest('a, button, [role="menu"], [role="dialog"]')) return
    prefs?.toggleExpanded()
  }

  const renderItem = (item: NavItemDef) => {
    const active = isNavItemActive(item, pathname)
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={active ? 'page' : undefined}
        className={navRowClass('rail', active)}
      >
        <NavRowContent
          host="rail"
          icon={
            <NavIcon
              name={item.icon}
              className={`h-4 w-4 ${active ? 'text-ui-accent-text' : ''}`}
            />
          }
          label={item.label}
        />
      </Link>
    )
  }

  return (
    <aside
      onClick={onRailClick}
      className="nav-ui app-nav-rail app-nav-enter-left fixed inset-y-0 left-0 z-40 hidden cursor-pointer flex-col md:flex"
      aria-label="Primary navigation"
    >
      {/* wordmark — doubles as the expand/collapse toggle. The liquid-metal
          hive mark holds the icon column in both widths; the "CRIBBLE."
          label slides in beside it when expanded. */}
      <div className="relative h-14 shrink-0 overflow-hidden">
        <button
          type="button"
          onClick={() => prefs?.toggleExpanded()}
          aria-label={toggleLabel}
          aria-expanded={expanded}
          className={`absolute inset-0 text-left ${NAV_FOCUS}`}
        >
          <span className="absolute left-0 top-0 flex h-full w-16 items-center justify-center">
            <LiquidMark size={24} title="Cribble" still={markStill} />
          </span>
          <span className="nav-wordmark-full absolute left-14 top-0 flex h-full items-center">
            <NavWordmark />
          </span>
        </button>
      </div>

      {/* Outside the scrolling list below: these three open panels to the
          right of the rail, and a scroll container would clip them. */}
      <div className="flex shrink-0 flex-col gap-0.5 pb-2">
        {!navUser.loaded ? (
          <div className="mx-2 flex h-9 items-center" aria-hidden>
            <span className="flex w-12 shrink-0 items-center justify-center">
              <span className="h-6 w-6 animate-pulse rounded-full bg-ui-raised" />
            </span>
          </div>
        ) : navUser.user ? (
          <AccountMenu
            user={navUser.user}
            activeDevice={navUser.activeDevice}
            onLogout={navUser.logout}
            variant="rail"
          />
        ) : (
          <Link href="/login" className={navRowClass('rail')}>
            <NavRowContent host="rail" icon={<NavIcon name="signIn" />} label="Sign in" />
          </Link>
        )}
        <UserSearch variant="rail" />
        <NotificationBell variant="rail" placement="side" />
      </div>

      {/* Tier-gated set: Team appears once the session may open the team
          console (seesTeamNav) and never for anyone else. */}
      <nav
        aria-label="Pages"
        className="app-nav-rail-body flex min-h-0 flex-1 flex-col gap-0.5 border-t border-ui-line py-2"
      >
        {visibleNavItems(navUser.user).map(renderItem)}
      </nav>

      <div className="flex shrink-0 flex-col gap-0.5 border-t border-ui-line py-2">
        {status && <SyncRow status={status} />}
        <NavAudioToggle host="rail" />
        <NavSettingsButton host="rail" signedOut={signedOut} />
        <ThemeToggle variant="rail" />
        <button
          type="button"
          onClick={() => prefs?.toggleExpanded()}
          aria-label={toggleLabel}
          aria-expanded={expanded}
          aria-keyshortcuts="["
          className={navRowClass('rail')}
        >
          <NavRowContent
            host="rail"
            icon={<NavIcon name="sidebar" />}
            label="Collapse"
            trailing={<Keycap>[</Keycap>}
            tip="Expand · ["
          />
        </button>
      </div>
    </aside>
  )
}
