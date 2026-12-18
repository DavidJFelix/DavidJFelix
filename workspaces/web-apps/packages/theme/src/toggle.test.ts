import {expect, test, vi} from 'vitest'
import {bindThemeToggle} from './toggle'

// Deterministic matchMedia stand-in: tests flip `prefersDark` and dispatch the
// change listeners the binding registered, mirroring a live OS switch.
interface FakeMediaQuery {
  matches: boolean
  addEventListener: (type: string, listener: () => void) => void
  removeEventListener: (type: string, listener: () => void) => void
}

let prefersDark = false
let mediaListeners: Array<() => void> = []

// In-memory Storage stand-in. Node 26 defines a global localStorage getter
// that is undefined without --localstorage-file and shadows jsdom's, so tests
// stub their own instead of relying on the environment.
function createFakeStorage(): Storage {
  const store = new Map<string, string>()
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

const deniedStorage = {
  getItem: () => {
    throw new Error('denied')
  },
  setItem: () => {
    throw new Error('denied')
  },
}

interface SetupOptions {
  osPrefersDark?: boolean
  storedMode?: string
  storageKey?: string
  storage?: object
}

// Called at the top of every test (repo style: no lifecycle hooks).
function setup({osPrefersDark = false, storedMode, storageKey, storage}: SetupOptions = {}) {
  prefersDark = osPrefersDark
  mediaListeners = []
  vi.stubGlobal('matchMedia', (): FakeMediaQuery => {
    return {
      get matches() {
        return prefersDark
      },
      addEventListener: (_type, listener) => {
        mediaListeners.push(listener)
      },
      removeEventListener: (_type, listener) => {
        mediaListeners = mediaListeners.filter((entry) => entry !== listener)
      },
    }
  })
  const fakeStorage = createFakeStorage()
  if (storedMode !== undefined) {
    fakeStorage.setItem(storageKey ?? 'theme', storedMode)
  }
  vi.stubGlobal('localStorage', storage ?? fakeStorage)

  const root = document.documentElement
  root.classList.remove('light', 'dark')
  root.style.colorScheme = ''
  delete root.dataset.themeMode

  document.querySelector('#theme-toggle')?.remove()
  const toggle = document.createElement('button')
  toggle.id = 'theme-toggle'
  toggle.setAttribute('aria-label', 'Toggle color theme')
  document.body.append(toggle)
  const unbind = bindThemeToggle(toggle, storageKey === undefined ? {} : {storageKey})
  return {toggle, unbind}
}

function fireMediaChange(nextPrefersDark: boolean) {
  prefersDark = nextPrefersDark
  for (const listener of mediaListeners) {
    listener()
  }
}

test('binding applies the stored mode and labels the button with the next mode', () => {
  const {toggle, unbind} = setup({storedMode: 'dark'})

  const root = document.documentElement
  expect(root.classList.contains('dark')).toBe(true)
  expect(root.dataset.themeMode).toBe('dark')
  expect(toggle.getAttribute('aria-label')).toBe('Switch to system theme')
  expect(toggle.getAttribute('title')).toBe('Switch to system theme')
  unbind()
})

test('an invalid stored mode reads as system', () => {
  const {toggle, unbind} = setup({storedMode: 'blue', osPrefersDark: true})

  expect(document.documentElement.dataset.themeMode).toBe('system')
  expect(document.documentElement.classList.contains('dark')).toBe(true)
  expect(toggle.getAttribute('aria-label')).toBe('Switch to light theme')
  unbind()
})

test('a click cycles the mode, persists it, and applies the scheme', () => {
  const {toggle, unbind} = setup({storedMode: 'light'})

  toggle.click()

  const root = document.documentElement
  expect(localStorage.getItem('theme')).toBe('dark')
  expect(root.classList.contains('dark')).toBe(true)
  expect(root.classList.contains('light')).toBe(false)
  expect(root.style.colorScheme).toBe('dark')
  expect(root.dataset.themeMode).toBe('dark')
  expect(toggle.getAttribute('aria-label')).toBe('Switch to system theme')
  unbind()
})

test('cycling from system resolves the explicit next mode', () => {
  const {toggle, unbind} = setup({osPrefersDark: true, storedMode: 'system'})

  toggle.click()

  expect(localStorage.getItem('theme')).toBe('light')
  expect(document.documentElement.classList.contains('light')).toBe(true)
  expect(document.documentElement.style.colorScheme).toBe('light')
  unbind()
})

test('storage that throws reads as system and a click still cycles in memory', () => {
  const {toggle, unbind} = setup({storage: deniedStorage})
  expect(document.documentElement.dataset.themeMode).toBe('system')

  toggle.click()

  expect(document.documentElement.dataset.themeMode).toBe('light')
  expect(document.documentElement.classList.contains('light')).toBe(true)
  unbind()
})

test('follows a live OS preference change while in system mode', () => {
  const {unbind} = setup({storedMode: 'system'})

  fireMediaChange(true)

  expect(document.documentElement.classList.contains('dark')).toBe(true)
  expect(document.documentElement.style.colorScheme).toBe('dark')
  expect(document.documentElement.dataset.themeMode).toBe('system')
  unbind()
})

test('ignores OS preference changes under an explicit mode', () => {
  const {unbind} = setup({storedMode: 'light'})

  fireMediaChange(true)

  expect(document.documentElement.classList.contains('dark')).toBe(false)
  unbind()
})

test("adopts another tab's choice from the storage event", () => {
  const {unbind} = setup({storedMode: 'system'})
  localStorage.setItem('theme', 'dark')

  window.dispatchEvent(new StorageEvent('storage', {key: 'theme', newValue: 'dark'}))

  expect(document.documentElement.classList.contains('dark')).toBe(true)
  expect(document.documentElement.dataset.themeMode).toBe('dark')
  unbind()
})

test('a cleared store falls back to system', () => {
  const {unbind} = setup({osPrefersDark: true, storedMode: 'light'})
  localStorage.clear()

  window.dispatchEvent(new StorageEvent('storage', {key: null}))

  expect(document.documentElement.dataset.themeMode).toBe('system')
  expect(document.documentElement.classList.contains('dark')).toBe(true)
  unbind()
})

test('ignores storage events for unrelated keys', () => {
  const {unbind} = setup({storedMode: 'light'})
  localStorage.setItem('other', 'dark')

  window.dispatchEvent(new StorageEvent('storage', {key: 'other', newValue: 'dark'}))

  expect(document.documentElement.classList.contains('dark')).toBe(false)
  expect(document.documentElement.dataset.themeMode).toBe('light')
  unbind()
})

test('unreadable storage on a cross-tab event parses to system', () => {
  const {unbind} = setup({storedMode: 'dark'})
  vi.stubGlobal('localStorage', deniedStorage)

  window.dispatchEvent(new StorageEvent('storage', {key: 'theme'}))

  expect(document.documentElement.dataset.themeMode).toBe('system')
  unbind()
})

test('a custom storage key is honored end to end', () => {
  const {toggle, unbind} = setup({storedMode: 'light', storageKey: 'custom-theme'})

  toggle.click()
  expect(localStorage.getItem('custom-theme')).toBe('dark')

  localStorage.setItem('custom-theme', 'system')
  window.dispatchEvent(new StorageEvent('storage', {key: 'custom-theme', newValue: 'system'}))
  expect(document.documentElement.dataset.themeMode).toBe('system')
  unbind()
})

test('unbind removes the click, storage, and OS preference listeners', () => {
  const {toggle, unbind} = setup({storedMode: 'light'})

  unbind()
  toggle.click()
  localStorage.setItem('theme', 'dark')
  window.dispatchEvent(new StorageEvent('storage', {key: 'theme', newValue: 'dark'}))

  expect(mediaListeners).toHaveLength(0)
  expect(document.documentElement.dataset.themeMode).toBe('light')
  expect(toggle.getAttribute('aria-label')).toBe('Switch to dark theme')
})
