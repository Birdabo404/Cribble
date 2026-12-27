// @vitest-environment jsdom
import { act, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SettingsModalProvider, useSettingsModal } from '@/components/settings/SettingsModalContext'
import type { MeUser } from '@/types/dashboard'
import { AccountMenu } from './AccountMenu'

vi.mock('next/navigation', () => ({ usePathname: () => '/leaderboard' }))
vi.mock('next/link', () => ({
  default: ({ href, onClick, ...rest }: ComponentProps<'a'>) => (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault()
        onClick?.(e)
      }}
      {...rest}
    />
  )
}))

const USER: MeUser = {
  id: 1,
  twitter_username: 'birdabo',
  twitter_name: 'sui',
  twitter_profile_image: '',
  subscription_tier: 'PRO'
}

let host: HTMLDivElement
let root: Root
let section: string | null
let staff: boolean
const onLogout = vi.fn()

function Probe() {
  section = useSettingsModal().section
  return null
}

const render = (user: MeUser = USER, variant: 'rail' | 'pill' = 'rail') =>
  act(() =>
    root.render(
      <SettingsModalProvider>
        <AccountMenu user={user} activeDevice={null} onLogout={onLogout} variant={variant} />
        <Probe />
      </SettingsModalProvider>
    )
  )
const trigger = () => host.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')!
const menu = () => host.querySelector<HTMLElement>('[role="menu"]')
const items = () => Array.from(host.querySelectorAll<HTMLElement>('[role="menuitem"]'))
const labels = () => items().map((item) => item.textContent)
const item = (label: string) => items().find((el) => el.textContent === label)!
// async: the staff check resolves inside the same act.
const open = () => act(async () => trigger().click())
const press = (key: string) =>
  act(() => {
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  })

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  staff = false
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: staff })))
  onLogout.mockClear()
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

describe('AccountMenu', () => {
  it('lists sentence-case items with no arrows', async () => {
    render()
    expect(menu()).toBeNull()
    await open()
    expect(labels()).toEqual([
      'Profile',
      'Achievements',
      'Settings',
      'Cribble Premium',
      'Privacy & Security',
      'Sign out'
    ])
    expect(menu()?.textContent).toContain('@birdabo')
    expect(menu()?.textContent).toContain('PRO')
    expect(menu()?.textContent).not.toContain('→')
  })

  it('sits on the opaque nav surface, not on glass', async () => {
    render()
    await open()
    expect(menu()?.classList.contains('nav-pop')).toBe(true)
    expect(menu()?.className).not.toContain('glass')
  })

  it('adds the team console and the admin panel for those who have them', async () => {
    staff = true
    render({ ...USER, team_authority: 'owner' })
    await open()
    expect(labels()).toContain('Command Deck')
    expect(labels()).toContain('Admin Panel')
  })

  it('calls the console Team for a member who does not run it', async () => {
    render({ ...USER, team_member: true })
    await open()
    expect(labels()).toContain('Team')
    expect(labels()).not.toContain('Command Deck')
  })

  it('moves through the items with the arrow keys, wrapping at the ends', async () => {
    render()
    await open()
    expect(document.activeElement).toBe(item('Profile'))
    press('ArrowDown')
    expect(document.activeElement).toBe(item('Achievements'))
    press('End')
    expect(document.activeElement).toBe(item('Sign out'))
    press('ArrowDown')
    expect(document.activeElement).toBe(item('Profile'))
    press('ArrowUp')
    expect(document.activeElement).toBe(item('Sign out'))
  })

  it.each(['Escape', 'Tab'])('closes on %s and hands focus back to the trigger', async (key) => {
    render()
    await open()
    press(key)
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe(trigger())
  })

  it('closes on a press outside, not on one inside', async () => {
    render()
    await open()
    act(() => {
      menu()!.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    })
    expect(menu()).not.toBeNull()
    act(() => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    })
    expect(menu()).toBeNull()
  })

  it.each([
    ['Settings', 'account'],
    ['Cribble Premium', 'billing'],
    ['Privacy & Security', 'privacy']
  ])('%s opens the %s section and closes the menu', async (label, expected) => {
    render()
    await open()
    act(() => item(label).click())
    expect(section).toBe(expected)
    expect(menu()).toBeNull()
  })

  it('signs out', async () => {
    render()
    await open()
    act(() => item('Sign out').click())
    expect(onLogout).toHaveBeenCalledOnce()
  })

  it('keeps the avatar half of the pill a plain link to the profile', () => {
    render(USER, 'pill')
    expect(host.querySelector('[aria-label="View profile"]')?.getAttribute('href')).toBe(
      '/u/birdabo'
    )
    expect(menu()).toBeNull()
  })
})
