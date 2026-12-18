import {expect, test} from 'vitest'
import {applyThemeToDocument} from './document'

const THEME_COLORS = {light: '#ffffff', dark: '#0a0a0a'}

function themeColorMeta() {
  return document.querySelector('meta[name="theme-color"]')
}

// Called at the top of every test (repo style: no lifecycle hooks).
function setup() {
  const root = document.documentElement
  root.classList.remove('light', 'dark')
  root.style.colorScheme = ''
  delete root.dataset.themeMode
  themeColorMeta()?.remove()
}

test('writes the resolved scheme and the mode to the root element', () => {
  setup()
  document.documentElement.classList.add('light')

  applyThemeToDocument({state: {mode: 'system', resolvedColorScheme: 'dark'}})

  const root = document.documentElement
  expect(root.classList.contains('dark')).toBe(true)
  expect(root.classList.contains('light')).toBe(false)
  expect(root.style.colorScheme).toBe('dark')
  expect(root.dataset.themeMode).toBe('system')
})

test('creates the theme-color meta for the resolved scheme', () => {
  setup()

  applyThemeToDocument({
    state: {mode: 'dark', resolvedColorScheme: 'dark'},
    themeColors: THEME_COLORS,
  })

  expect(themeColorMeta()?.getAttribute('content')).toBe('#0a0a0a')
})

test('updates an existing theme-color meta in place', () => {
  setup()
  applyThemeToDocument({
    state: {mode: 'dark', resolvedColorScheme: 'dark'},
    themeColors: THEME_COLORS,
  })

  applyThemeToDocument({
    state: {mode: 'light', resolvedColorScheme: 'light'},
    themeColors: THEME_COLORS,
  })

  expect(document.querySelectorAll('meta[name="theme-color"]')).toHaveLength(1)
  expect(themeColorMeta()?.getAttribute('content')).toBe('#ffffff')
})

test('leaves the theme-color meta alone without theme colors', () => {
  setup()

  applyThemeToDocument({state: {mode: 'dark', resolvedColorScheme: 'dark'}})

  expect(themeColorMeta()).toBeNull()
})
