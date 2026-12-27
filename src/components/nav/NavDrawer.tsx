'use client'

// Mobile slide-over navigation. Always mounted (the shell layout persists
// across route changes) so open/close both run as CSS transitions; items
// cascade in with per-row transition delays once the panel is open. While
// closed it is visibility:hidden, so nothing in it can be tabbed to.

import { useEffect, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { formatRelative } from '@/components/dashboard-v2/format'
import { UserAvatar } from '@/components/dashboard-v3/AccountMenu'
import { LiquidMark } from '@/components/brand/LiquidMark'
import { ThemeToggle } from '@/components/ThemeToggle'
import { NavIcon } from './NavIcon'
import { NavAudioToggle, NavSettingsButton } from './NavQuickControls'
import { connectionMeta, useNavStatus } from './NavStatusContext'
import {
  NavRowContent,
  NavWordmark,
  navDangerRowClass,
  navIconButtonClass,
  navRowClass
} from './navChrome'
import {
  isNavItemActive,
  isOwnProfilePath,
  ownProfileHref,
  visibleNavItems
} from './navItems'
import { UserSearch } from './UserSearch'
import type { NavUserState } from './useNavUser'

/** One slot of the entrance cascade. The delay lives on this wrapper, so the
 *  row inside still answers hover and press immediately. */
function Cascade({ open, slot, children }: { open: boolean; slot: number; children: ReactNode }) {
  return (
    <div
      style={{ transitionDelay: open ? `${80 + slot * 30}ms` : '0ms' }}
      className={`transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
        open ? 'translate-x-0 opacity-100' : '-translate-x-2 opacity-0'
      }`}
    >
      {children}
    </div>
  )
}

export function NavDrawer({
  open,
  onClose,
  navUser
}: {
  open: boolean
  onClose: () => void
  navUser: NavUserState
}) {
  const pathname = usePathname() ?? ''
  const status = useNavStatus()
  const { user } = navUser

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      // Let a nested overlay that already handled Escape (the search box)
      // consume it instead of closing the whole drawer underneath it.
      if (e.key === 'Escape' && !e.defaultPrevented) onClose()
    }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [open, onClose])

  const onOwnProfile = isOwnProfilePath(pathname, user?.twitter_username)
  const meta = status ? connectionMeta(status.connection) : null

  return (
    /* z-[70]: over the floating feedback button (z-[60]), which would
       otherwise sit on the footer; under the settings modal (z-[80]). */
    <div
      className={`nav-ui fixed inset-0 z-[70] transition-[visibility] duration-[320ms] motion-reduce:transition-none md:hidden ${
        open ? 'visible' : 'pointer-events-none invisible'
      }`}
      aria-hidden={!open}
    >
      <div
        onClick={onClose}
        aria-hidden
        className={`absolute inset-0 bg-[rgb(0_0_0/0.6)] transition-opacity duration-300 motion-reduce:transition-none ${
          open ? 'opacity-100' : 'opacity-0'
        }`}
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Navigation"
        className={`absolute inset-y-0 left-0 flex w-[280px] flex-col border-r border-ui-line bg-ui-ground transition-transform duration-[320ms] ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-14 shrink-0 items-center justify-between pl-[22px] pr-2">
          <span className="flex items-center gap-2.5">
            {/* still while closed: the drawer stays mounted for its CSS
                transitions, and an offscreen shader would idle a WebGL
                context; the metal eases in as the panel slides open */}
            <LiquidMark size={20} still={!open} />
            <NavWordmark />
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation"
            className={navIconButtonClass()}
          >
            <NavIcon name="close" className="h-[18px] w-[18px]" />
          </button>
        </div>

        <nav className="min-h-0 flex-1 overflow-y-auto pb-2" aria-label="Pages">
          <div className="flex flex-col gap-0.5 pb-2">
            {user && (
              <Cascade open={open} slot={0}>
                <Link
                  href={ownProfileHref(user.twitter_username)}
                  onClick={onClose}
                  aria-current={onOwnProfile ? 'page' : undefined}
                  className={navRowClass('drawer', onOwnProfile)}
                >
                  <NavRowContent
                    host="drawer"
                    icon={<UserAvatar user={user} className="h-7 w-7" />}
                    label={
                      <span className="text-ui-ink">@{user.twitter_username || 'user'}</span>
                    }
                    trailing={
                      <span className="text-[12px] font-normal text-ui-ink-3">Profile</span>
                    }
                  />
                </Link>
              </Cascade>
            )}
            {/* The drawer variant expands inline below the row; `enabled`
                tracks the drawer so the closed-but-mounted panel can't sit
                open offscreen or catch the "/" shortcut. */}
            <Cascade open={open} slot={1}>
              <UserSearch variant="drawer" enabled={open} />
            </Cascade>
          </div>

          <div className="flex flex-col gap-0.5 border-t border-ui-line pt-2">
            {visibleNavItems(user).map((item, i) => {
              const active = isNavItemActive(item, pathname)
              return (
                <Cascade key={item.href} open={open} slot={i + 2}>
                  <Link
                    href={item.href}
                    onClick={onClose}
                    aria-current={active ? 'page' : undefined}
                    className={navRowClass('drawer', active)}
                  >
                    <NavRowContent
                      host="drawer"
                      icon={
                        <NavIcon
                          name={item.icon}
                          className={`h-4 w-4 ${active ? 'text-ui-accent-text' : ''}`}
                        />
                      }
                      label={item.label}
                    />
                  </Link>
                </Cascade>
              )
            })}
          </div>
        </nav>

        <div className="flex shrink-0 flex-col gap-0.5 border-t border-ui-line pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2">
          {status && meta && (
            <button
              type="button"
              onClick={status.onSync}
              disabled={status.syncing}
              aria-label={`Sync now (${meta.label.toLowerCase()})`}
              className={`${navRowClass('drawer')} disabled:opacity-60`}
            >
              <NavRowContent
                host="drawer"
                icon={
                  <NavIcon
                    name="sync"
                    className={`h-4 w-4 ${status.syncing ? 'animate-spin' : ''}`}
                  />
                }
                label={status.syncing ? 'Syncing…' : 'Sync'}
                trailing={
                  <span className="flex items-center gap-1.5 text-[12px] font-normal tabular-nums text-ui-ink-3">
                    <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
                    {meta.label} · {formatRelative(status.lastSync)}
                  </span>
                }
              />
            </button>
          )}
          <NavAudioToggle host="drawer" />
          <NavSettingsButton
            host="drawer"
            signedOut={navUser.loaded && !user}
            onOpen={onClose}
          />
          <ThemeToggle variant="drawer" />
          {navUser.loaded && user && (
            <button
              type="button"
              onClick={navUser.logout}
              className={navDangerRowClass('drawer')}
            >
              <NavRowContent host="drawer" icon={<NavIcon name="signOut" />} label="Sign out" />
            </button>
          )}
        </div>
      </aside>
    </div>
  )
}
