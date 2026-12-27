'use client'

// Sticky top bar — the horizontal variant of the nav shell, and the
// fallback chrome on mobile (where the rail would be impractical). Same
// language as the rail: destinations beside the wordmark, utilities as icon
// buttons on the right. The bar is opaque; its bottom edge appears once
// content has scrolled underneath.

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { formatRelative } from '@/components/dashboard-v2/format'
import { AccountMenu } from '@/components/dashboard-v3/AccountMenu'
import { NotificationBell } from '@/components/dashboard-v3/NotificationBell'
import { LiquidMark } from '@/components/brand/LiquidMark'
import { NavIcon } from './NavIcon'
import { NavAudioToggle, NavSettingsButton } from './NavQuickControls'
import { connectionMeta, useNavStatus } from './NavStatusContext'
import { NAV_FOCUS, NavWordmark, navIconButtonClass, navTabClass } from './navChrome'
import { isNavItemActive, visibleNavItems } from './navItems'
import { NavDrawer } from './NavDrawer'
import { UserSearch, isUserSearchRoute } from './UserSearch'
import type { NavUserState } from './useNavUser'

export function NavTopBar({
  navUser,
  markStill = false,
  className = ''
}: {
  navUser: NavUserState
  /** True while the bar is CSS-hidden (md:hidden under the left-rail
      position) — the wordmark renders its static image instead of holding
      a live WebGL shader offscreen. */
  markStill?: boolean
  className?: string
}) {
  const pathname = usePathname() ?? ''
  const status = useNavStatus()
  const [scrolled, setScrolled] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const closeDrawer = useCallback(() => setDrawerOpen(false), [])

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  // Close the drawer whenever navigation lands somewhere new.
  useEffect(() => {
    setDrawerOpen(false)
  }, [pathname])

  const meta = status ? connectionMeta(status.connection) : null

  return (
    <>
      <header
        data-scrolled={scrolled || undefined}
        className={`nav-ui app-nav-topbar app-nav-enter-top fixed inset-x-0 top-0 z-40 ${className}`}
      >
        {/* gutters: 1rem below md; max-width/padding pre-scaled by 0.9 at
            md+ to align with the page-zoom-out content */}
        <div className="mx-auto flex h-14 w-full max-w-[64.8rem] items-center gap-1 px-4 md:gap-4 md:px-[1.35rem]">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation"
            aria-haspopup="dialog"
            aria-expanded={drawerOpen}
            className={`${navIconButtonClass()} -ml-3 md:hidden`}
          >
            <NavIcon name="menu" className="h-[18px] w-[18px]" />
          </button>

          <Link
            href="/dashboard"
            aria-label="Cribble"
            className={`flex h-11 shrink-0 items-center gap-2.5 rounded-lg transition-opacity duration-150 hover:opacity-80 md:h-8 ${NAV_FOCUS}`}
          >
            <LiquidMark size={20} still={markStill} />
            {/* on the narrowest phones the mark alone carries the brand and
                the identity cluster on the right never moves */}
            <NavWordmark className="hidden min-[360px]:inline" />
          </Link>

          <nav className="hidden items-center gap-0.5 md:flex" aria-label="Primary navigation">
            {visibleNavItems(navUser.user)
              .filter((item) => item.topBar)
              .map((item) => {
                const active = isNavItemActive(item, pathname)
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    className={navTabClass(active)}
                  >
                    {item.label}
                  </Link>
                )
              })}
          </nav>

          {/* Sync and search come and go with the route, so they sit at the
              open end of the cluster and nothing after them moves. */}
          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            {status && meta && (
              <button
                type="button"
                onClick={status.onSync}
                disabled={status.syncing}
                aria-label={`Sync now (${meta.label.toLowerCase()})`}
                title={`${status.syncing ? 'Syncing…' : 'Sync'} · ${meta.label} · last sync ${formatRelative(status.lastSync)}`}
                className={`${navIconButtonClass()} max-md:hidden disabled:opacity-60`}
              >
                <NavIcon
                  name="sync"
                  className={`h-4 w-4 ${status.syncing ? 'animate-spin' : ''}`}
                />
                <span
                  className={`absolute right-1 top-1 h-1.5 w-1.5 rounded-full ${meta.dotClass}`}
                />
              </button>
            )}

            {/* user search — only where finding people is the page's job
                (profiles + leaderboard). md+ only: mobile searches from the
                drawer instead. */}
            {isUserSearchRoute(pathname) && (
              <UserSearch variant="chip" className="hidden md:block" />
            )}

            <div className="hidden items-center gap-0.5 md:flex">
              <NavAudioToggle host="topbar" />
              <NavSettingsButton host="topbar" signedOut={navUser.loaded && !navUser.user} />
            </div>

            <NotificationBell />

            <div className="ml-1.5 flex shrink-0">
              {!navUser.loaded ? (
                /* mirrors the account pill footprint */
                <span className="h-11 w-[84px] animate-pulse rounded-full bg-ui-raised md:h-9 md:w-[66px]" />
              ) : navUser.user ? (
                <AccountMenu
                  user={navUser.user}
                  activeDevice={navUser.activeDevice}
                  onLogout={navUser.logout}
                />
              ) : (
                <Link
                  href="/login"
                  className={`flex h-11 items-center rounded-lg border border-ui-line-strong px-3 text-[13px] font-medium text-ui-ink transition-colors duration-150 hover:bg-ui-raised md:h-8 ${NAV_FOCUS}`}
                >
                  Sign in
                </Link>
              )}
            </div>
          </div>
        </div>
      </header>

      <NavDrawer open={drawerOpen} onClose={closeDrawer} navUser={navUser} />
    </>
  )
}
