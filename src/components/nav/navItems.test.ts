import { describe, expect, it } from 'vitest'
import {
  NAV_ITEMS,
  isOwnProfilePath,
  ownProfileHref,
  seesTeamNav,
  visibleNavItems,
  type TeamNavUser
} from './navItems'

function user(partial: TeamNavUser): TeamNavUser {
  return partial
}

function showsTeam(session: TeamNavUser | null | undefined): boolean {
  return visibleNavItems(session).some((item) => item.href === '/teams')
}

describe('seesTeamNav', () => {
  it('is hidden for signed-out visitors and ordinary pilots', () => {
    expect(seesTeamNav(null)).toBe(false)
    expect(seesTeamNav(undefined)).toBe(false)
    expect(seesTeamNav(user({ subscription_tier: 'PRO' }))).toBe(false)
    expect(seesTeamNav(user({ team_authority: null, team_member: false }))).toBe(false)
  })

  it('shows for a TEAM-tier account, even mid-review', () => {
    expect(seesTeamNav(user({ subscription_tier: 'TEAM' }))).toBe(true)
  })

  it('shows for an active OWNER affiliate', () => {
    expect(seesTeamNav(user({ subscription_tier: 'PRO', team_authority: 'owner' }))).toBe(
      true
    )
  })

  it('shows for a signed ACTIVE member — the read-only console they can already open', () => {
    expect(seesTeamNav(user({ subscription_tier: 'PRO', team_member: true }))).toBe(true)
  })
})

describe('visibleNavItems', () => {
  it('omits TEAM for everyone else', () => {
    expect(showsTeam(null)).toBe(false)
    expect(showsTeam(user({ subscription_tier: 'PRO' }))).toBe(false)
  })

  it('includes TEAM for members, owners, and TEAM-tier accounts', () => {
    expect(showsTeam(user({ team_member: true }))).toBe(true)
    expect(showsTeam(user({ team_authority: 'owner' }))).toBe(true)
    expect(showsTeam(user({ subscription_tier: 'TEAM' }))).toBe(true)
  })
})

describe('NAV_ITEMS', () => {
  it('lists app destinations in order, in sentence case', () => {
    expect(NAV_ITEMS.map((item) => item.label)).toEqual([
      'Dashboard',
      'Leaderboard',
      'Shop',
      'Bag',
      'Team'
    ])
  })

  it('leaves Profile to the account menu', () => {
    expect(NAV_ITEMS.some((item) => item.href.startsWith('/profile'))).toBe(false)
  })

  it('gives the top bar the four destinations everyone has', () => {
    expect(NAV_ITEMS.filter((item) => item.topBar).map((item) => item.href)).toEqual([
      '/dashboard',
      '/leaderboard',
      '/shop',
      '/bag'
    ])
  })
})

describe('own profile', () => {
  it('links to the public page, or to the /profile alias without a handle', () => {
    expect(ownProfileHref('birdabo')).toBe('/u/birdabo')
    expect(ownProfileHref('')).toBe('/profile')
    expect(ownProfileHref(undefined)).toBe('/profile')
  })

  it('matches your own profile and nobody else’s', () => {
    expect(isOwnProfilePath('/profile', undefined)).toBe(true)
    expect(isOwnProfilePath('/u/Birdabo', 'birdabo')).toBe(true)
    expect(isOwnProfilePath('/u/birdabo2', 'birdabo')).toBe(false)
    expect(isOwnProfilePath('/u/kestrel', undefined)).toBe(false)
  })
})
