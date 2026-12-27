import type { MeUser } from '@/types/dashboard'
import type { NavIconName } from './NavIcon'

export interface NavItemDef {
  href: string
  label: string
  icon: NavIconName
  /** Active only on an exact pathname match (e.g. /dashboard must not
   *  light up while on /dashboard/achievements). */
  exact?: boolean
  /** Rendered as a link in the top-bar variant. Items excluded here stay
   *  reachable via the rail, the mobile drawer, and the account menu. */
  topBar?: boolean
  /** Only rendered when the session may open the team console
   *  (see visibleNavItems / seesTeamNav). */
  teamOnly?: boolean
}

// App destinations only. Profile is not one of them: it belongs to the account
// (the account menu in the rail and top bar, the identity row in the drawer).
export const NAV_ITEMS: NavItemDef[] = [
  { href: '/dashboard', label: 'Dashboard', icon: 'console', exact: true, topBar: true },
  { href: '/leaderboard', label: 'Leaderboard', icon: 'standings', topBar: true },
  { href: '/shop', label: 'Shop', icon: 'shop', topBar: true },
  { href: '/bag', label: 'Bag', icon: 'bag', topBar: true },
  // Company accounts, owners, and signed members get /teams (the page
  // adapts: command deck / read-only console / buy page). The roster
  // console at /team stays reachable from the deck. Everyone else never
  // sees the row (visibleNavItems filters it out).
  { href: '/teams', label: 'Team', icon: 'team', exact: true, teamOnly: true }
]

/** The signed-in user's own profile: the public page when there is a handle
 *  to build it from, else /profile, which redirects there. */
export function ownProfileHref(username: string | null | undefined): string {
  return username ? `/u/${encodeURIComponent(username)}` : '/profile'
}

export function isOwnProfilePath(
  pathname: string,
  username: string | null | undefined
): boolean {
  if (pathname === '/profile') return true
  return (
    Boolean(username) && pathname.toLowerCase() === ownProfileHref(username).toLowerCase()
  )
}

export type TeamNavUser = Pick<
  MeUser,
  'subscription_tier' | 'team_authority' | 'team_member'
>

/** True when the session may open the team console: any TEAM-tier
 *  account (even mid-review; the page itself explains the pending
 *  state), an active OWNER affiliate, or a signed ACTIVE member — /me
 *  carries both resolveTeamAuthority and resolveTeamMembership so the
 *  surface they can already open is one click away. */
export function seesTeamNav(user: TeamNavUser | null | undefined): boolean {
  return (
    user?.subscription_tier === 'TEAM' ||
    user?.team_authority === 'owner' ||
    user?.team_member === true
  )
}

/** Nav items the current session may see. Signed-out visitors get the
 *  base set; TEAM is gated through seesTeamNav. */
export function visibleNavItems(user: TeamNavUser | null | undefined): NavItemDef[] {
  const seesTeamRow = seesTeamNav(user)
  return NAV_ITEMS.filter((item) => !item.teamOnly || seesTeamRow)
}

export function isNavItemActive(item: NavItemDef, pathname: string): boolean {
  if (item.exact) return pathname === item.href
  return pathname === item.href || pathname.startsWith(`${item.href}/`)
}
