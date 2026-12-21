import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from 'react'
import type {ThemeBootstrapOptions} from './bootstrap'
import {
  createThemeController,
  NEXT_THEME_MODE,
  type ResolvedColorScheme,
  THEME_MODES,
  type ThemeController,
  type ThemeMode,
  type ThemeState,
} from './controller'
import {applyThemeToDocument} from './document'

// The bootstrap's options, so that the bootstrap and the provider read one storage key.
interface ThemeProviderProps extends ThemeBootstrapOptions {
  children: ReactNode
}

interface ThemeContextValue {
  // Undefined until mounted so render output derived from useTheme() matches
  // the SSR markup first, then flips. The pre-paint bootstrap already painted
  // the real scheme, so the gate is invisible to the user.
  mode?: ThemeMode
  modes: ThemeMode[]
  resolvedColorScheme?: ResolvedColorScheme
  setMode: (mode: ThemeMode) => void
  // Sets the next mode from NEXT_THEME_MODE, with one identity across renders.
  cycleMode: () => void
}

// What the server renders with: the defaults every fresh client also starts
// from, so hydration output is stable regardless of the visitor's persistence.
const SERVER_STATE: ThemeState = {mode: 'system', resolvedColorScheme: 'light'}

// Consumers import the mode vocabulary from here so this binding is the one
// app-facing module; the controller stays an implementation detail.
export {NEXT_THEME_MODE, type ResolvedColorScheme, type ThemeMode} from './controller'

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined)

// One controller per storage key for the page's lifetime, so it survives SPA
// navigation and a remount.
const controllers = new Map<string, ThemeController>()

function controllerFor(storageKey: string): ThemeController {
  let controller = controllers.get(storageKey)
  if (controller === undefined) {
    controller = createThemeController({storageKey})
    controllers.set(storageKey, controller)
  }
  return controller
}

/**
 * Applies the theme of the controller for `storageKey` to the document and gives it to `useTheme`.
 * Give it the options object that `createThemeBootstrapScript` gets.
 */
export function ThemeProvider({children, storageKey, themeColors}: ThemeProviderProps) {
  const controller = controllerFor(storageKey)
  const state = useSyncExternalStore(controller.subscribe, controller.getState, () => SERVER_STATE)

  const mounted = useSyncExternalStore(
    () => () => {}, // Subscribe - there's nothing to subscribe to
    () => true, // Client snapshot: we are hydrated
    () => false, // Server snapshot: we are not hydrated
  )

  useEffect(() => {
    applyThemeToDocument({state, themeColors})
  }, [state, themeColors])

  const setMode = useCallback(
    (next: ThemeMode) => {
      controller.setMode(next)
    },
    [controller],
  )

  const cycleMode = useCallback(() => {
    controller.setMode(NEXT_THEME_MODE[controller.getState().mode])
  }, [controller])

  const contextValue = useMemo<ThemeContextValue>(
    () => ({
      mode: mounted ? state.mode : undefined,
      modes: THEME_MODES,
      resolvedColorScheme: mounted ? state.resolvedColorScheme : undefined,
      setMode,
      cycleMode,
    }),
    [mounted, state, setMode, cycleMode],
  )

  return <ThemeContext.Provider value={contextValue}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeContextValue {
  return (
    useContext(ThemeContext) ?? {
      modes: [],
      setMode: () => {},
      cycleMode: () => {},
    }
  )
}
