import type {ThemeColorPair} from './bootstrap'
import type {ThemeState} from './controller'

export interface ApplyThemeParams {
  state: ThemeState
  themeColors?: ThemeColorPair
}

function setThemeColorMeta(color: string): void {
  let meta = document.querySelector('meta[name="theme-color"]')
  if (meta === null) {
    meta = document.createElement('meta')
    meta.setAttribute('name', 'theme-color')
    // Not append(): @cloudflare/workers-types puts its HTMLRewriter Element signature on the global.
    document.head.appendChild(meta)
  }
  meta.setAttribute('content', color)
}

export function applyThemeToDocument({state, themeColors}: ApplyThemeParams): void {
  const root = document.documentElement
  root.classList.remove('light', 'dark')
  root.classList.add(state.resolvedColorScheme)
  root.style.colorScheme = state.resolvedColorScheme
  root.dataset.themeMode = state.mode
  if (themeColors !== undefined) {
    setThemeColorMeta(themeColors[state.resolvedColorScheme])
  }
}
