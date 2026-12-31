import { Children, isValidElement, type ReactElement, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'

const { jar } = vi.hoisted(() => ({ jar: {} as Record<string, string> }))

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (name in jar ? { name, value: jar[name] } : undefined)
  }),
  headers: async () =>
    new Headers({
      'user-agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
    })
}))
vi.mock('@/components/SpaceBackdrop', () => ({ default: () => null }))
vi.mock('@/components/ThemeToggle', () => ({ ThemeToggle: () => null }))
vi.mock('@/components/brand/LiquidMark', () => ({ LiquidMark: () => null }))

import LoginPage from './page'
import { LoginPanel } from './LoginPanel'
import { LAST_PROVIDER_COOKIE } from '@/lib/auth/lastProvider'

async function panelProps(): Promise<ComponentProps<typeof LoginPanel>> {
  const tree: ReactElement<{ children?: ReactNode }> = await LoginPage({
    searchParams: Promise.resolve({})
  })
  const panel = Children.toArray(tree.props.children).find(
    (child) => isValidElement(child) && child.type === LoginPanel
  )
  if (!isValidElement(panel)) throw new Error('LoginPanel was not rendered')
  return panel.props as ComponentProps<typeof LoginPanel>
}

beforeEach(() => {
  for (const key of Object.keys(jar)) delete jar[key]
  vi.stubEnv('GOOGLE_CLIENT_ID', '')
  vi.stubEnv('GOOGLE_CLIENT_SECRET', '')
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('LoginPage last-used cookie', () => {
  it.each(['github', 'google', 'twitter'] as const)(
    'reads a valid cribble_last_provider cookie (%s) and passes it to LoginPanel',
    async (provider) => {
      jar[LAST_PROVIDER_COOKIE] = provider
      expect((await panelProps()).lastUsed).toBe(provider)
    }
  )

  it('passes null when the cookie is missing', async () => {
    expect((await panelProps()).lastUsed).toBeNull()
  })

  it('passes null when the cookie holds an unexpected value', async () => {
    for (const bad of ['gitlab', 'GitHub', 'x', 'toString', '{"email":"person@example.com"}']) {
      jar[LAST_PROVIDER_COOKIE] = bad
      expect((await panelProps()).lastUsed).toBeNull()
    }
  })

  it('passes lastUsed explicitly even when Google sign-in is disabled, leaving suppression to ProviderLinks', async () => {
    jar[LAST_PROVIDER_COOKIE] = 'google'
    const props = await panelProps()
    expect(props.googleEnabled).toBe(false)
    expect(props.lastUsed).toBe('google')
  })
})
