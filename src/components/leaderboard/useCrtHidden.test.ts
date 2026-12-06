import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CRT_HIDDEN_KEY,
  getCrtHiddenServerSnapshot,
  parseCrtHidden,
  readCrtHidden,
  resetCrtHiddenForTest,
  subscribeCrtHidden,
  useCrtHidden,
  writeCrtHidden
} from './useCrtHidden'

type StorageListener = (event: StorageEvent) => void

function installMockWindow(initial: Record<string, string> = {}, options?: { throwStorage?: boolean }) {
  const store = new Map<string, string>(Object.entries(initial))
  const listeners = new Map<string, Set<StorageListener>>()

  const localStorage = {
    getItem(key: string): string | null {
      if (options?.throwStorage) throw new Error('Storage blocked')
      return store.has(key) ? store.get(key)! : null
    },
    setItem(key: string, value: string): void {
      if (options?.throwStorage) throw new Error('Storage blocked')
      store.set(key, String(value))
    },
    removeItem(key: string): void {
      if (options?.throwStorage) throw new Error('Storage blocked')
      store.delete(key)
    },
    clear(): void {
      if (options?.throwStorage) throw new Error('Storage blocked')
      store.clear()
    }
  }

  const mockWindow = {
    localStorage,
    addEventListener(type: string, fn: StorageListener) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(fn)
    },
    removeEventListener(type: string, fn: StorageListener) {
      listeners.get(type)?.delete(fn)
    }
  }

  vi.stubGlobal('window', mockWindow)

  return {
    store,
    listenerCount(type: string) {
      return listeners.get(type)?.size ?? 0
    },
    dispatchStorage(key: string | null, newValue: string | null = null) {
      const event = { key, newValue } as StorageEvent
      listeners.get('storage')?.forEach((fn) => fn(event))
    }
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  resetCrtHiddenForTest()
})

describe('parseCrtHidden', () => {
  it('only treats exact "1" as hidden', () => {
    expect(parseCrtHidden('1')).toBe(true)
    expect(parseCrtHidden('0')).toBe(false)
    expect(parseCrtHidden('')).toBe(false)
    expect(parseCrtHidden('true')).toBe(false)
    expect(parseCrtHidden(null)).toBe(false)
    expect(parseCrtHidden(undefined)).toBe(false)
  })
})

describe('SSR safety', () => {
  it('returns null from the server snapshot and renders without throwing on the server', () => {
    expect(getCrtHiddenServerSnapshot()).toBeNull()
    expect(readCrtHidden()).toBe(false)

    function Probe() {
      const { hidden, showCrt } = useCrtHidden()
      return createElement('div', { 'data-hidden': String(hidden), 'data-show': String(showCrt) })
    }

    const html = renderToStaticMarkup(createElement(Probe))
    expect(html).toBe('<div data-hidden="false" data-show="false"></div>')
  })
})

describe('useCrtHidden store', () => {
  it('persists to localStorage under cribble:crt-hidden and notifies same-tab subscribers', () => {
    const { store } = installMockWindow()
    const onChange = vi.fn()
    const unsubscribe = subscribeCrtHidden(onChange)

    expect(readCrtHidden()).toBe(false)

    writeCrtHidden(true)
    expect(store.get(CRT_HIDDEN_KEY)).toBe('1')
    expect(readCrtHidden()).toBe(true)
    expect(onChange).toHaveBeenCalledTimes(1)

    writeCrtHidden(false)
    expect(store.get(CRT_HIDDEN_KEY)).toBe('0')
    expect(readCrtHidden()).toBe(false)
    expect(onChange).toHaveBeenCalledTimes(2)

    unsubscribe()
  })

  it('syncs across tabs via the storage event and ignores unrelated keys', () => {
    const mock = installMockWindow()
    const onChange = vi.fn()
    const unsubscribe = subscribeCrtHidden(onChange)

    expect(mock.listenerCount('storage')).toBe(1)

    mock.store.set('unrelated-key', '1')
    mock.dispatchStorage('unrelated-key', '1')
    expect(onChange).not.toHaveBeenCalled()

    mock.store.set(CRT_HIDDEN_KEY, '1')
    mock.dispatchStorage(CRT_HIDDEN_KEY, '1')
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(readCrtHidden()).toBe(true)

    // localStorage.clear() emits key: null
    mock.store.clear()
    mock.dispatchStorage(null, null)
    expect(onChange).toHaveBeenCalledTimes(2)
    expect(readCrtHidden()).toBe(false)

    unsubscribe()
    expect(mock.listenerCount('storage')).toBe(0)
  })

  it('falls back to in-memory state when localStorage throws', () => {
    installMockWindow({}, { throwStorage: true })
    const onChange = vi.fn()
    const unsubscribe = subscribeCrtHidden(onChange)

    expect(readCrtHidden()).toBe(false)
    writeCrtHidden(true)
    expect(readCrtHidden()).toBe(true)
    expect(onChange).toHaveBeenCalledTimes(1)

    writeCrtHidden(false)
    expect(readCrtHidden()).toBe(false)
    expect(onChange).toHaveBeenCalledTimes(2)

    unsubscribe()
  })
})
