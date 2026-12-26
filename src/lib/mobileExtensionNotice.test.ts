import { afterEach, describe, expect, it, vi } from 'vitest'
import { dismissMobileNotice, isMobileNoticeDismissed } from './mobileExtensionNotice'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('mobile extension notice', () => {
  it('is remembered per user', () => {
    const store = new Map<string, string>()
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value)
      }
    })
    expect(isMobileNoticeDismissed(1)).toBe(false)
    dismissMobileNotice(1)
    expect(isMobileNoticeDismissed(1)).toBe(true)
    expect(isMobileNoticeDismissed(2)).toBe(false)
  })

  it('stays quiet when storage is blocked', () => {
    vi.stubGlobal('window', {
      get localStorage(): Storage {
        throw new Error('blocked')
      }
    })
    expect(() => dismissMobileNotice(1)).not.toThrow()
    expect(isMobileNoticeDismissed(1)).toBe(true)
  })
})
