import {createThemeController, type ThemeControllerOptions} from './controller'
import {applyThemeToDocument} from './document'
import {NEXT_THEME_MODE} from './schema'

/** Options of `bindThemeToggle`; the same as the options of `createThemeController`. */
export type ThemeToggleOptions = ThemeControllerOptions

/**
 * Binds an app's toggle button to a new theme controller, for pages without a framework.
 *
 * @returns A function that removes the click listener and destroys the controller.
 */
export function bindThemeToggle(
  toggle: HTMLButtonElement,
  options: ThemeToggleOptions = {},
): () => void {
  const controller = createThemeController(options)

  function render(): void {
    const state = controller.getState()
    applyThemeToDocument({state})
    const label = `Switch to ${NEXT_THEME_MODE[state.mode]} theme`
    toggle.setAttribute('aria-label', label)
    toggle.setAttribute('title', label)
  }

  function cycleMode(): void {
    controller.setMode(NEXT_THEME_MODE[controller.getState().mode])
  }

  render()
  controller.subscribe(render)
  toggle.addEventListener('click', cycleMode)

  return () => {
    toggle.removeEventListener('click', cycleMode)
    controller.destroy()
  }
}
