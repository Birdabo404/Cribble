// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ProviderLinks } from './ProviderLinks'

let host: HTMLDivElement
let root: Root

function render(lastUsed?: 'github' | 'google' | 'twitter' | string | null, googleEnabled = true) {
  act(() => {
    root.render(
      <ProviderLinks
        invite={null}
        googleEnabled={googleEnabled}
        lastUsed={lastUsed as 'github' | 'google' | 'twitter' | null | undefined}
      />
    )
  })
}

const links = () => Array.from(host.querySelectorAll('a'))
const linkFor = (hrefPart: string) =>
  links().find((anchor) => anchor.getAttribute('href')?.startsWith(hrefPart))!
const pillFor = (hrefPart: string) => linkFor(hrefPart).querySelector('.lg-last-pill')

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  // Let React handle link clicks without jsdom trying to leave the document.
  window.addEventListener('click', preventNavigation)
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  window.removeEventListener('click', preventNavigation)
  vi.unstubAllGlobals()
})

function preventNavigation(event: Event) {
  event.preventDefault()
}

describe('ProviderLinks last used badge', () => {
  it('renders the pill on the matching provider only and keeps button order', () => {
    for (const [provider, label, hrefPart] of [
      ['github', 'GitHub', '/api/auth/github'],
      ['google', 'Google', '/api/auth/google'],
      ['twitter', 'X', '/api/auth/twitter']
    ] as const) {
      render(provider)

      const hrefs = links().map((anchor) => anchor.getAttribute('href'))
      expect(hrefs).toEqual(['/api/auth/github', '/api/auth/google', '/api/auth/twitter'])
      expect(links()).toHaveLength(3)
      expect(host.querySelectorAll('.lg-last-pill')).toHaveLength(1)

      const pill = pillFor(hrefPart)
      expect(pill).not.toBeNull()
      expect(pill!.textContent).toBe('Last used')
      expect(pill!.getAttribute('aria-hidden')).toBe('true')
      expect(pill!.querySelector('.lg-last-pill-dot')).not.toBeNull()

      const anchor = linkFor(hrefPart)
      // Pill is aria-hidden so "(last used)" is exposed once via aria-label.
      expect(anchor.textContent).toContain(`Continue with ${label}`)
      expect(anchor.getAttribute('aria-label')).toBe(`Continue with ${label} (last used)`)

      for (const other of links()) {
        if (other !== anchor) {
          expect(other.querySelector('.lg-last-pill')).toBeNull()
          expect(other.getAttribute('aria-label')).toBeNull()
        }
      }
    }
  })

  it('shows no badge when the cookie is missing', () => {
    render(undefined)
    expect(host.querySelector('.lg-last-pill')).toBeNull()
    for (const anchor of links()) expect(anchor.getAttribute('aria-label')).toBeNull()

    render(null)
    expect(host.querySelector('.lg-last-pill')).toBeNull()
  })

  it('shows no badge for an invalid cookie value', () => {
    render('facebook')
    expect(host.querySelector('.lg-last-pill')).toBeNull()

    render('')
    expect(host.querySelector('.lg-last-pill')).toBeNull()
  })

  it('shows no badge for Google when googleEnabled is false', () => {
    render('google', false)
    expect(links().map((a) => a.getAttribute('href'))).toEqual([
      '/api/auth/github',
      '/api/auth/twitter'
    ])
    expect(host.querySelector('.lg-last-pill')).toBeNull()
  })

  it('hides the badge while its button reads Opening and restores it on pageshow', () => {
    render('github')
    expect(pillFor('/api/auth/github')).not.toBeNull()

    act(() => {
      linkFor('/api/auth/github').dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true })
      )
    })

    const anchor = linkFor('/api/auth/github')
    expect(anchor.textContent).toContain('Opening GitHub…')
    expect(anchor.textContent).not.toContain('Last used')
    expect(anchor.querySelector('.lg-last-pill')).toBeNull()
    expect(anchor.getAttribute('aria-label')).toBeNull()

    act(() => {
      window.dispatchEvent(new Event('pageshow'))
    })
    expect(pillFor('/api/auth/github')).not.toBeNull()
    expect(anchor.getAttribute('aria-label')).toBe('Continue with GitHub (last used)')
  })

  it('keeps showing another provider badge while a different button opens', () => {
    render('twitter')
    act(() => {
      linkFor('/api/auth/github').dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true })
      )
    })
    expect(pillFor('/api/auth/twitter')).not.toBeNull()
  })
})
