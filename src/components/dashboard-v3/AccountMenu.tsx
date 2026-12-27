'use client'

// Account menu for the nav shell: a row at the top of the rail, or a split
// pill in the top bar (avatar → profile, chevron → menu). The panel is the
// opaque .nav-pop surface; it opens over leaderboards and artwork, and none
// of that may show through the text.

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { NavIcon, type NavIconName } from '@/components/nav/NavIcon'
import { NAV_DANGER, NAV_FOCUS, NavRowContent, navRowClass } from '@/components/nav/navChrome'
import { isOwnProfilePath, ownProfileHref, seesTeamNav } from '@/components/nav/navItems'
import { useSettingsModal } from '@/components/settings/SettingsModalContext'
import type { SettingsSectionId } from '@/components/settings/sectionIds'
import type { ActiveDevice, MeUser } from '@/types/dashboard'

const ITEM_BASE = `group flex h-11 w-full items-center gap-2.5 rounded-md px-2 text-left text-[13px] font-medium transition-[color,background-color,transform] duration-150 active:scale-[0.99] md:h-8 ${NAV_FOCUS}`
const ITEM = `${ITEM_BASE} text-ui-ink-2 hover:bg-ui-raised hover:text-ui-ink`
const ITEM_DANGER = `${ITEM_BASE} ${NAV_DANGER}`
const GROUP = 'border-t border-ui-line p-1.5'

function ItemIcon({ name }: { name: NavIconName }) {
  return (
    <span className="shrink-0 text-ui-ink-3 transition-colors duration-150 group-hover:text-current">
      <NavIcon name={name} />
    </span>
  )
}

export function UserAvatar({ user, className }: { user: MeUser; className: string }) {
  const shape = `${className} shrink-0 rounded-full bg-ui-raised`
  return user.twitter_profile_image ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={user.twitter_profile_image} alt="" className={`${shape} object-cover`} />
  ) : (
    <span className={`${shape} border border-ui-line`} aria-hidden />
  )
}

function TierBadge({ tier }: { tier: MeUser['subscription_tier'] }) {
  const label = (tier || 'FREE').toUpperCase()
  return (
    <span
      className={`flex h-[18px] shrink-0 items-center rounded px-1.5 text-[10px] font-semibold leading-none tracking-[0.04em] ${
        label === 'FREE'
          ? 'bg-ui-raised text-ui-ink-2'
          : 'bg-ui-accent/[0.12] text-ui-accent-text'
      }`}
    >
      {label}
    </span>
  )
}

function Chevron({ open }: { open: boolean }) {
  return (
    <NavIcon
      name="chevronDown"
      className={`h-3.5 w-3.5 text-ui-ink-3 transition-transform duration-150 ${
        open ? 'rotate-180' : ''
      }`}
    />
  )
}

export function AccountMenu({
  user,
  onLogout,
  variant = 'pill'
}: {
  user: MeUser
  /** Accepted for nav-shell API compatibility; the device panel now lives
   *  in the settings modal's Account section. */
  activeDevice: ActiveDevice | null
  onLogout: () => void
  /** 'pill' = avatar pill for the top bar; 'rail' = command-rail row with a
   *  menu flying out to the right. */
  variant?: 'pill' | 'rail'
}) {
  const pathname = usePathname() ?? ''
  const [open, setOpen] = useState(false)
  const [isStaff, setIsStaff] = useState(false)
  const staffCheckedRef = useRef(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const { openSettings } = useSettingsModal()

  const close = useCallback(() => setOpen(false), [])

  // Settings rows open the floating modal in place instead of navigating.
  const openSettingsSection = (section: SettingsSectionId) => {
    close()
    openSettings(section)
  }

  // Staff check is lazy (first menu open only) and self-scoped: the
  // endpoint 403s for regular users and only ever reveals the caller's
  // own role, so nothing about other admins leaks to the client.
  useEffect(() => {
    if (!open || staffCheckedRef.current) return
    staffCheckedRef.current = true
    fetch('/api/admin/me', { credentials: 'include' })
      .then((res) => setIsStaff(res.ok))
      .catch(() => setIsStaff(false))
  }, [open])

  useEffect(() => {
    if (!open) return
    menuRef.current
      ?.querySelector<HTMLElement>('[role="menuitem"]')
      ?.focus({ preventScroll: true })
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      triggerRef.current?.focus({ preventScroll: true })
    }
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  // Menu keyboard model: arrows wrap through the items, Home/End jump, and
  // Tab leaves the menu (closing it) rather than walking every row.
  const onMenuKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Tab') {
      // Back to the trigger first, so Tab continues from there.
      triggerRef.current?.focus({ preventScroll: true })
      close()
      return
    }
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []
    )
    if (items.length === 0) return
    const at = items.indexOf(document.activeElement as HTMLElement)
    let next: number
    switch (e.key) {
      case 'ArrowDown':
        next = (at + 1) % items.length
        break
      case 'ArrowUp':
        next = (at <= 0 ? items.length : at) - 1
        break
      case 'Home':
        next = 0
        break
      case 'End':
        next = items.length - 1
        break
      default:
        return
    }
    e.preventDefault()
    items[next].focus()
  }

  const handle = `@${user.twitter_username || 'user'}`
  const onOwnProfile = isOwnProfilePath(pathname, user.twitter_username)
  const triggerProps = {
    ref: triggerRef,
    type: 'button' as const,
    onClick: () => setOpen((v) => !v),
    'aria-label': 'Open account menu',
    'aria-expanded': open,
    'aria-haspopup': 'menu' as const
  }

  return (
    /* shrink-0: as a top-bar flex child the identity pill must never
       compress when the row runs tight. */
    <div ref={rootRef} className="relative shrink-0">
      {variant === 'rail' ? (
        <button {...triggerProps} className={navRowClass('rail', open || onOwnProfile)}>
          <NavRowContent
            host="rail"
            icon={<UserAvatar user={user} className="h-6 w-6" />}
            label={<span className="text-ui-ink">{handle}</span>}
            trailing={<Chevron open={open} />}
            tip={handle}
          />
        </button>
      ) : (
        <div
          className={`flex h-11 items-stretch overflow-hidden rounded-full border transition-colors duration-150 md:h-9 ${
            open ? 'border-ui-line-strong' : 'border-ui-line hover:border-ui-line-strong'
          }`}
        >
          <Link
            href={ownProfileHref(user.twitter_username)}
            onClick={close}
            title="View profile"
            aria-label="View profile"
            aria-current={onOwnProfile ? 'page' : undefined}
            className={`flex items-center rounded-l-full pl-1 pr-1.5 transition-colors duration-150 hover:bg-ui-raised ${NAV_FOCUS}`}
          >
            <UserAvatar user={user} className="h-8 w-8 md:h-[26px] md:w-[26px]" />
          </Link>
          <button
            {...triggerProps}
            className={`flex min-w-9 items-center justify-center rounded-r-full pr-1 transition-colors duration-150 hover:bg-ui-raised md:min-w-7 ${NAV_FOCUS} ${
              open ? 'bg-ui-raised' : ''
            }`}
          >
            <Chevron open={open} />
          </button>
        </div>
      )}

      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Account"
          onKeyDown={onMenuKeyDown}
          data-side={variant === 'rail' ? 'right' : 'bottom'}
          className={`nav-pop absolute z-50 max-h-[calc(100dvh-5rem)] w-60 overflow-y-auto rounded-xl ${
            variant === 'rail'
              ? 'left-full top-0 ml-2 origin-top-left'
              : 'right-0 top-full mt-2 origin-top-right'
          }`}
        >
          <div role="none" className="flex items-center gap-2.5 px-3.5 py-3">
            <UserAvatar user={user} className="h-8 w-8" />
            <div className="min-w-0 flex-1 leading-[18px]">
              <div className="truncate text-[13px] font-semibold text-ui-ink">
                {user.twitter_name || user.twitter_username || 'User'}
              </div>
              <div className="truncate text-[12px] text-ui-ink-3">{handle}</div>
            </div>
            <TierBadge tier={user.subscription_tier} />
          </div>

          <div role="group" aria-label="Profile" className={GROUP}>
            <Link
              href={ownProfileHref(user.twitter_username)}
              onClick={close}
              role="menuitem"
              tabIndex={-1}
              className={ITEM}
            >
              <ItemIcon name="pilot" />
              Profile
            </Link>
            <Link
              href="/dashboard/achievements"
              onClick={close}
              role="menuitem"
              tabIndex={-1}
              className={ITEM}
            >
              <ItemIcon name="award" />
              Achievements
            </Link>
            {/* Same gate as the Team nav row: company accounts, owners, and
                signed members reach the console they can already open.
                Operators get the command-deck label; members get Team,
                because they land on the read-only cut. */}
            {seesTeamNav(user) && (
              <Link
                href="/teams"
                onClick={close}
                role="menuitem"
                tabIndex={-1}
                className={ITEM}
              >
                <ItemIcon name="team" />
                {user.subscription_tier === 'TEAM' || user.team_authority === 'owner'
                  ? 'Command Deck'
                  : 'Team'}
              </Link>
            )}
          </div>

          <div role="group" aria-label="Account and preferences" className={GROUP}>
            <button
              type="button"
              onClick={() => openSettingsSection('account')}
              role="menuitem"
              tabIndex={-1}
              className={ITEM}
            >
              <ItemIcon name="settings" />
              Settings
            </button>
            <button
              type="button"
              onClick={() => openSettingsSection('billing')}
              role="menuitem"
              tabIndex={-1}
              className={ITEM}
            >
              <ItemIcon name="crown" />
              Cribble Premium
            </button>
            <button
              type="button"
              onClick={() => openSettingsSection('privacy')}
              role="menuitem"
              tabIndex={-1}
              className={ITEM}
            >
              <ItemIcon name="privacy" />
              Privacy &amp; Security
            </button>
            {isStaff && (
              <Link
                href="/admin"
                onClick={close}
                role="menuitem"
                tabIndex={-1}
                className={ITEM}
              >
                <ItemIcon name="shield" />
                Admin Panel
              </Link>
            )}
          </div>

          <div role="none" className={GROUP}>
            <button
              type="button"
              onClick={onLogout}
              role="menuitem"
              tabIndex={-1}
              className={ITEM_DANGER}
            >
              <ItemIcon name="signOut" />
              Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
