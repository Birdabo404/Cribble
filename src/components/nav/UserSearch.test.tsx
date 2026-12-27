// @vitest-environment jsdom
import { StrictMode, act, useState, type ComponentProps, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SettingsModalProvider } from '@/components/settings/SettingsModalContext'
import type { UserSearchResult } from '@/types/profile'
import { NavDrawer } from './NavDrawer'
import { UserSearch } from './UserSearch'

const navMocks = vi.hoisted(() => ({
  pathname: '/leaderboard',
  push: vi.fn()
}))

vi.mock('next/navigation', () => ({
  usePathname: () => navMocks.pathname,
  useRouter: () => ({ push: navMocks.push })
}))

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

// Lightweight stand-ins for NavDrawer's sibling chrome in integration tests.
vi.mock('@/components/brand/LiquidMark', () => ({ LiquidMark: () => <span /> }))
vi.mock('@/components/ThemeToggle', () => ({ ThemeToggle: () => null }))
vi.mock('./NavQuickControls', () => ({
  NavAudioToggle: () => null,
  NavSettingsButton: () => null
}))

const ROWS: UserSearchResult[] = [
  {
    userId: 8,
    username: 'birdabo',
    display_name: 'sui',
    profile_image: null,
    score: 81410,
    isPrivate: true
  },
  {
    userId: 13,
    username: 'Birdabo404',
    display_name: 'sui brain',
    profile_image: null,
    score: 25925,
    isPrivate: false
  },
  {
    userId: 21,
    username: 'birding',
    display_name: 'Birder',
    profile_image: null,
    score: 100,
    isPrivate: false
  }
]

type FetchCall = { url: string; init?: RequestInit }
let fetchCalls: FetchCall[] = []
let fetchHandler: (url: string, init?: RequestInit) => Promise<unknown>

function jsonResponse(payload: unknown, ok = true, status = ok ? 200 : 500) {
  return Promise.resolve({ ok, status, json: async () => payload })
}

let host: HTMLDivElement
let root: Root

function render(ui: ReactNode) {
  act(() => root.render(ui))
}

const trigger = () =>
  host.querySelector<HTMLButtonElement>('button[aria-label="Search users"]')!

const input = () => host.querySelector<HTMLInputElement>('input[aria-label="Search users"]')

const dialog = () => host.querySelector<HTMLElement>('[role="dialog"]')

const inputOrThrow = () => {
  const el = input()
  if (!el) throw new Error('search input is not mounted')
  return el
}

const panel = () => inputOrThrow().closest('div.mx-2, div[role="dialog"]') as HTMLElement

const resultLinks = () =>
  Array.from(host.querySelectorAll<HTMLAnchorElement>('a[href^="/u/"]'))

async function flush() {
  for (let i = 0; i < 8; i++) await Promise.resolve()
}

async function advance(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms)
    await flush()
  })
}

function typeQuery(value: string) {
  act(() => {
    const el = inputOrThrow()
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    setter.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function pressKey(el: Element | Window, key: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ...init
  })
  act(() => {
    el.dispatchEvent(event)
  })
  return event
}

async function openAndSearch(query = 'bird', rows: UserSearchResult[] = ROWS) {
  act(() => trigger().click())
  typeQuery(query)
  fetchHandler = () => jsonResponse({ success: true, users: rows })
  await advance(250)
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  // Prove focus and open do not depend on an animation-frame callback running.
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1))
  navMocks.pathname = '/leaderboard'
  navMocks.push.mockClear()
  fetchCalls = []
  fetchHandler = () => jsonResponse({ success: true, users: [] })
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      fetchCalls.push({ url: String(url), init })
      return fetchHandler(String(url), init)
    })
  )
  // jsdom reports zero boxes by default; real visible chrome has rects.
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('UserSearch variants, focus, and surfaces', () => {
  it.each(['rail', 'chip', 'drawer'] as const)(
    'opens and focuses the input on click in the %s variant',
    (variant) => {
      render(<UserSearch variant={variant} />)
      expect(trigger().getAttribute('aria-expanded')).toBe('false')
      act(() => trigger().click())
      expect(trigger().getAttribute('aria-expanded')).toBe('true')
      expect(inputOrThrow()).not.toBeNull()
      expect(document.activeElement).toBe(inputOrThrow())
    }
  )

  it('focuses the input cleanly under React StrictMode when opening via click or /', () => {
    render(
      <StrictMode>
        <UserSearch variant="chip" />
      </StrictMode>
    )
    act(() => trigger().click())
    expect(document.activeElement).toBe(inputOrThrow())

    pressKey(inputOrThrow(), 'Escape')
    expect(input()).toBeNull()

    pressKey(window, '/')
    expect(inputOrThrow()).not.toBeNull()
    expect(document.activeElement).toBe(inputOrThrow())
  })

  it('supports icon as a backwards-compatible alias for the chip dropdown', () => {
    render(<UserSearch variant="icon" />)
    act(() => trigger().click())
    expect(dialog()).not.toBeNull()
    expect(dialog()!.getAttribute('data-side')).toBe('bottom')
    expect(dialog()!.classList.contains('nav-pop')).toBe(true)
  })

  it('uses opaque --ui-* elevated surfaces, never glass-pop, and unclipped rail flyout classes', () => {
    render(<UserSearch key="rail" variant="rail" />)
    act(() => trigger().click())
    const railPanel = dialog()!
    expect(railPanel.classList.contains('nav-pop')).toBe(true)
    expect(railPanel.className).not.toContain('glass-pop')
    expect(railPanel.className).toContain('left-full')
    expect(railPanel.className).toContain('top-0')
    expect(railPanel.className).toContain('z-50')

    render(<UserSearch key="chip" variant="chip" />)
    act(() => trigger().click())
    expect(dialog()!.classList.contains('nav-pop')).toBe(true)
    expect(dialog()!.className).not.toContain('glass-pop')

    render(<UserSearch key="drawer" variant="drawer" />)
    act(() => trigger().click())
    const drawerPanel = panel()
    expect(drawerPanel.className).toContain('bg-ui-surface')
    expect(drawerPanel.className).not.toContain('glass-pop')
  })

  it('handles / and enabled=false shortcut guards cleanly', () => {
    render(<UserSearch variant="rail" enabled={false} />)
    pressKey(window, '/')
    expect(input()).toBeNull()

    render(<UserSearch variant="rail" enabled={true} />)
    // Modifier chords like Cmd+/ do not hijack search.
    pressKey(window, '/', { metaKey: true })
    expect(input()).toBeNull()

    pressKey(window, '/')
    expect(inputOrThrow()).not.toBeNull()

    // Closing with enabled=false parks an open panel (drawer slid offscreen).
    act(() => trigger().click())
    render(<UserSearch variant="rail" enabled={false} />)
    expect(input()).toBeNull()
    pressKey(window, '/')
    expect(input()).toBeNull()
  })

  it('ignores / when another input is focused or the variant has no client rects', () => {
    const otherInput = document.body.appendChild(document.createElement('input'))
    render(<UserSearch variant="chip" />)
    pressKey(otherInput, '/')
    expect(input()).toBeNull()

    vi.mocked(Element.prototype.getClientRects).mockReturnValue([] as unknown as DOMRectList)
    pressKey(window, '/')
    expect(input()).toBeNull()
    otherInput.remove()
  })
})

describe('UserSearch query lifecycle', () => {
  it('debounces fetches so rapid keystrokes only fire the final query', async () => {
    fetchHandler = () => jsonResponse({ success: true, users: ROWS })
    render(<UserSearch variant="chip" />)
    act(() => trigger().click())

    typeQuery('b')
    await advance(100)
    typeQuery('bi')
    await advance(100)
    typeQuery('bir')
    expect(fetchCalls).toHaveLength(0)

    await advance(249)
    expect(fetchCalls).toHaveLength(0)
    await advance(1)
    expect(fetchCalls).toHaveLength(1)
    expect(fetchCalls[0].url).toBe('/api/users/search?q=bir')
    expect(host.textContent).toContain('sui')
  })

  it('strips a leading @ in the client fetch and treats a bare @ as idle', async () => {
    fetchHandler = () => jsonResponse({ success: true, users: ROWS })
    render(<UserSearch variant="rail" />)
    act(() => trigger().click())

    typeQuery('@birdabo')
    await advance(250)
    expect(fetchCalls.map((c) => c.url)).toEqual(['/api/users/search?q=birdabo'])
    expect(host.textContent).toContain('birdabo')

    typeQuery('@')
    await advance(500)
    expect(fetchCalls).toHaveLength(1)
    expect(host.textContent).toContain('Search by handle or display name')
    expect(host.textContent).not.toContain('No users found')
  })

  it('shows error on non-ok responses and network failures, and empty state on zero users', async () => {
    render(<UserSearch variant="chip" />)
    act(() => trigger().click())

    // Even if a 404 body carried JSON users, a non-ok status must be an error.
    fetchHandler = () =>
      jsonResponse({ success: true, users: ROWS }, false, 404)
    typeQuery('bird')
    await advance(250)
    expect(host.textContent).toContain('Search is unavailable right now')
    expect(resultLinks()).toHaveLength(0)

    fetchHandler = () => Promise.reject(new Error('offline'))
    typeQuery('bird2')
    await advance(250)
    expect(host.textContent).toContain('Search is unavailable right now')

    fetchHandler = () => jsonResponse({ success: true, users: [] })
    typeQuery('zzzznope')
    await advance(250)
    expect(host.textContent).toContain('No users found')
  })

  it('aborts the previous in-flight request on new keystrokes and ignores its late result', async () => {
    const pending: {
      resolve: (value: unknown) => void
      reject: (err: unknown) => void
      signal?: AbortSignal | null
    }[] = []

    fetchHandler = (url, init) => {
      if (url.includes('q=first')) {
        return new Promise((resolve, reject) => {
          pending.push({ resolve, reject, signal: init?.signal })
        })
      }
      return jsonResponse({ success: true, users: [ROWS[1]] })
    }

    render(<UserSearch variant="chip" />)
    act(() => trigger().click())

    typeQuery('first')
    await advance(250)
    expect(pending).toHaveLength(1)
    expect(pending[0].signal).toBeInstanceOf(AbortSignal)
    expect(pending[0].signal!.aborted).toBe(false)

    // New keystroke before first resolves: first is aborted immediately on cleanup.
    typeQuery('second')
    expect(pending[0].signal!.aborted).toBe(true)
    await advance(250)

    // Even if a non-cooperative transport resolves late, stale data never lands.
    await act(async () => {
      pending[0].resolve({ ok: true, json: async () => ({ success: true, users: [ROWS[2]] }) })
      await flush()
    })
    expect(host.textContent).toContain('sui brain')
    expect(host.textContent).not.toContain('Birder')
  })

  it('aborts an in-flight fetch when the query is cleared to empty', async () => {
    const signals: (AbortSignal | null | undefined)[] = []
    fetchHandler = (_url, init) => {
      signals.push(init?.signal)
      return new Promise(() => {})
    }

    render(<UserSearch variant="rail" />)
    act(() => trigger().click())
    typeQuery('alpha')
    await advance(250)
    expect(signals).toHaveLength(1)
    expect(signals[0]!.aborted).toBe(false)

    // Clearing the query cancels the active lookup too.
    typeQuery('')
    expect(signals[0]!.aborted).toBe(true)

    typeQuery('beta')
    await advance(250)
    expect(signals[1]!.aborted).toBe(false)
  })

  it('aborts an in-flight fetch when the component unmounts', async () => {
    const signals: (AbortSignal | null | undefined)[] = []
    fetchHandler = (_url, init) => {
      signals.push(init?.signal)
      return new Promise(() => {})
    }

    render(<UserSearch variant="rail" />)
    act(() => trigger().click())
    typeQuery('alpha')
    await advance(250)
    expect(signals).toHaveLength(1)
    expect(signals[0]!.aborted).toBe(false)

    act(() => root.unmount())
    expect(signals[0]!.aborted).toBe(true)
    host.remove()
    root = createRoot(host)
  })
})

describe('UserSearch keyboard, outside click, and result navigation', () => {
  it.each(['rail', 'chip', 'drawer'] as const)(
    'navigates results with ArrowDown/ArrowUp/Enter in %s',
    async (variant) => {
      fetchHandler = () => jsonResponse({ success: true, users: ROWS })
      render(<UserSearch variant={variant} />)
      act(() => trigger().click())
      typeQuery('bird')
      await advance(250)

      expect(resultLinks()).toHaveLength(3)
      // Active row starts at index 0.
      expect(resultLinks()[0].className).toContain('bg-ui-raised')

      pressKey(inputOrThrow(), 'ArrowDown')
      expect(resultLinks()[1].className).toContain('bg-ui-raised')

      pressKey(inputOrThrow(), 'ArrowDown')
      pressKey(inputOrThrow(), 'ArrowDown')
      // Clamped at the last row.
      expect(resultLinks()[2].className).toContain('bg-ui-raised')

      pressKey(inputOrThrow(), 'Enter')
      expect(navMocks.push).toHaveBeenCalledWith('/u/birding')
      expect(input()).toBeNull()

      // Reopen with results still cached and move up.
      act(() => trigger().click())
      await advance(250)
      pressKey(inputOrThrow(), 'ArrowDown')
      pressKey(inputOrThrow(), 'ArrowUp')
      pressKey(inputOrThrow(), 'ArrowUp')
      expect(resultLinks()[0].className).toContain('bg-ui-raised')
    }
  )

  it('does nothing on Enter when there are no results', async () => {
    fetchHandler = () => jsonResponse({ success: true, users: [] })
    render(<UserSearch variant="chip" />)
    act(() => trigger().click())
    typeQuery('nobody')
    await advance(250)
    pressKey(inputOrThrow(), 'Enter')
    expect(navMocks.push).not.toHaveBeenCalled()
  })

  it.each(['rail', 'chip', 'drawer'] as const)(
    'closes on Escape and on outside click, but not inside click, in %s',
    (variant) => {
      render(<UserSearch variant={variant} />)
      act(() => trigger().click())
      expect(inputOrThrow()).not.toBeNull()

      const insideDown = new Event('pointerdown', { bubbles: true, cancelable: true })
      act(() => {
        inputOrThrow().dispatchEvent(insideDown)
      })
      expect(inputOrThrow()).not.toBeNull()

      const esc = pressKey(inputOrThrow(), 'Escape')
      expect(esc.defaultPrevented).toBe(true)
      expect(input()).toBeNull()
      expect(document.activeElement).toBe(trigger())

      act(() => trigger().click())
      act(() => {
        document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
      })
      expect(input()).toBeNull()
      expect(trigger().getAttribute('aria-expanded')).toBe('false')
    }
  )

  it('stops Escape on the search input from closing a parent drawer host', () => {
    let parentEscapeCalls = 0
    render(
      <div
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !e.nativeEvent.defaultPrevented) parentEscapeCalls++
        }}
      >
        <UserSearch variant="drawer" />
      </div>
    )
    act(() => trigger().click())
    pressKey(inputOrThrow(), 'Escape')
    expect(parentEscapeCalls).toBe(0)
    expect(input()).toBeNull()
  })

  it('closes after clicking a result row across variants', async () => {
    fetchHandler = () => jsonResponse({ success: true, users: ROWS })
    let variantKey = 0
    for (const variant of ['rail', 'chip', 'drawer'] as const) {
      render(<UserSearch key={++variantKey} variant={variant} />)
      await openAndSearch('bird')
      const first = resultLinks()[0]
      expect(first.getAttribute('href')).toBe('/u/birdabo')
      act(() => first.click())
      expect(input()).toBeNull()
      expect(trigger().getAttribute('aria-expanded')).toBe('false')
    }
  })

  it('closes when pathname changes', () => {
    render(<UserSearch variant="chip" />)
    act(() => trigger().click())
    expect(dialog()).not.toBeNull()
    navMocks.pathname = '/u/birdabo'
    render(<UserSearch variant="chip" />)
    expect(dialog()).toBeNull()
  })

  it('marks Escape defaultPrevented on window when focus is outside the input so hosts do not also close', async () => {
    render(<UserSearch variant="chip" />)
    act(() => trigger().click())
    const link = document.createElement('a')
    document.body.appendChild(link)
    link.focus()

    expect(dialog()).not.toBeNull()
    const esc = pressKey(window, 'Escape')
    expect(esc.defaultPrevented).toBe(true)
    expect(dialog()).toBeNull()
    link.remove()
  })

  it('ignores a standalone AbortError rejection without flipping to the error state', async () => {
    fetchHandler = () => {
      const err = new Error('cancelled by transport')
      err.name = 'AbortError'
      return Promise.reject(err)
    }
    render(<UserSearch variant="chip" />)
    act(() => trigger().click())
    typeQuery('bird')
    await advance(250)
    expect(host.textContent).not.toContain('Search is unavailable right now')
  })

  it('returns focus to the trigger on Escape from a result link or the trigger itself', async () => {
    fetchHandler = () => jsonResponse({ success: true, users: ROWS })
    render(<UserSearch variant="rail" />)
    await openAndSearch('bird')

    const link = resultLinks()[0]
    link.focus()
    const escOnLink = pressKey(link, 'Escape')
    expect(escOnLink.defaultPrevented).toBe(true)
    expect(input()).toBeNull()
    expect(document.activeElement).toBe(trigger())

    act(() => trigger().click())
    trigger().focus()
    const escOnTrigger = pressKey(trigger(), 'Escape')
    expect(escOnTrigger.defaultPrevented).toBe(true)
    expect(input()).toBeNull()
    expect(document.activeElement).toBe(trigger())
  })
})

describe('UserSearch inside a real NavDrawer', () => {
  function DrawerHarness({ onCloseSpy }: { onCloseSpy: () => void }) {
    const [open, setOpen] = useState(true)
    return (
      <>
        <SettingsModalProvider>
          <NavDrawer
            open={open}
            onClose={() => {
              onCloseSpy()
              setOpen(false)
            }}
            navUser={{
              user: null,
              activeDevice: null,
              loaded: true,
              logout: async () => {}
            }}
          />
        </SettingsModalProvider>
        <output data-testid="drawer-state">{open ? 'open' : 'closed'}</output>
      </>
    )
  }

  const drawerState = () =>
    host.querySelector('[data-testid="drawer-state"]')?.textContent

  it('Escape on a result link closes only search, keeps the drawer open, and focuses the trigger', async () => {
    fetchHandler = () => jsonResponse({ success: true, users: ROWS })
    const onCloseSpy = vi.fn()
    render(<DrawerHarness onCloseSpy={onCloseSpy} />)

    // Open drawer search (the drawer is already open, so enabled=true).
    act(() => trigger().click())
    typeQuery('bird')
    await advance(250)
    expect(resultLinks().length).toBe(3)

    // Simulate tabbing from the input onto a result row before pressing Escape.
    resultLinks()[1].focus()
    expect(document.activeElement).toBe(resultLinks()[1])

    pressKey(resultLinks()[1], 'Escape')
    expect(onCloseSpy).not.toHaveBeenCalled()
    expect(drawerState()).toBe('open')
    expect(input()).toBeNull()
    expect(document.activeElement).toBe(trigger())
  })

  it('Escape on the trigger button while search is open does not close the drawer', () => {
    const onCloseSpy = vi.fn()
    render(<DrawerHarness onCloseSpy={onCloseSpy} />)

    act(() => trigger().click())
    expect(inputOrThrow()).not.toBeNull()

    trigger().focus()
    pressKey(trigger(), 'Escape')
    expect(onCloseSpy).not.toHaveBeenCalled()
    expect(drawerState()).toBe('open')
    expect(input()).toBeNull()
    expect(document.activeElement).toBe(trigger())

    // With search closed and focus on the trigger, Escape bubbles to the
    // drawer and closes it normally (including after a first Escape moved
    // focus from a result link back onto this trigger).
    pressKey(trigger(), 'Escape')
    expect(onCloseSpy).toHaveBeenCalledTimes(1)
    expect(drawerState()).toBe('closed')
  })

  it('supports the two-Escape flow from a result link: close search, then close drawer', async () => {
    fetchHandler = () => jsonResponse({ success: true, users: ROWS })
    const onCloseSpy = vi.fn()
    render(<DrawerHarness onCloseSpy={onCloseSpy} />)

    act(() => trigger().click())
    typeQuery('bird')
    await advance(250)
    resultLinks()[0].focus()

    pressKey(document.activeElement!, 'Escape')
    expect(input()).toBeNull()
    expect(drawerState()).toBe('open')
    expect(document.activeElement).toBe(trigger())

    // Focus is now on the closed search trigger; second Escape closes the drawer.
    pressKey(document.activeElement!, 'Escape')
    expect(onCloseSpy).toHaveBeenCalledTimes(1)
    expect(drawerState()).toBe('closed')
  })
})
