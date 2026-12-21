import {expect, test, vi} from 'vitest'
import {readStoredThemeMode} from './storage'

// In-memory Storage stand-in. Node 26 defines a global localStorage getter
// that is undefined without --localstorage-file and shadows jsdom's, so tests
// stub their own instead of relying on the environment.
function createFakeStorage(entries: Record<string, string> = {}): Storage {
  const store = new Map(Object.entries(entries))
  return {
    get length() {
      return store.size
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => [...store.keys()][index] ?? null,
    removeItem: (key: string) => {
      store.delete(key)
    },
    setItem: (key: string, value: string) => {
      store.set(key, value)
    },
  }
}

test.each(['light', 'dark', 'system'] as const)('reads the stored %s mode', (mode) => {
  vi.stubGlobal('localStorage', createFakeStorage({theme: mode}))
  expect(readStoredThemeMode('theme')).toBe(mode)
})

test('no stored mode reads as null', () => {
  vi.stubGlobal('localStorage', createFakeStorage())
  expect(readStoredThemeMode('theme')).toBeNull()
})

test('no localStorage at all reads as null', () => {
  vi.stubGlobal('localStorage', undefined)
  expect(readStoredThemeMode('theme')).toBeNull()
})

test('denied storage access reads as null', () => {
  vi.stubGlobal('localStorage', {
    getItem: () => {
      throw new Error('denied')
    },
  })
  expect(readStoredThemeMode('theme')).toBeNull()
})

test('an invalid stored mode is logged, removed, and reads as null', () => {
  const storage = createFakeStorage({theme: 'blue', other: 'kept'})
  vi.stubGlobal('localStorage', storage)
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

  expect(readStoredThemeMode('theme')).toBeNull()

  expect(storage.getItem('theme')).toBeNull()
  expect(storage.getItem('other')).toBe('kept')
  expect(warn).toHaveBeenCalledOnce()
  expect(warn.mock.calls[0]?.[0]).toContain('"blue"')
  warn.mockRestore()
})

test('an invalid stored mode still reads as null when storage refuses the remove', () => {
  vi.stubGlobal('localStorage', {
    getItem: () => 'blue',
    removeItem: () => {
      throw new Error('denied')
    },
  })
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

  expect(readStoredThemeMode('theme')).toBeNull()

  expect(warn).toHaveBeenCalledOnce()
  warn.mockRestore()
})
