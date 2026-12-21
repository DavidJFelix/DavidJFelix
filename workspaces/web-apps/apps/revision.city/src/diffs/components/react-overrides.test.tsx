import '@testing-library/jest-dom/vitest'
import type {CodeViewHandle, CodeViewProps} from '@pierre/diffs/react'
import type {ThemeLike} from '@pierre/theming'
import {render, screen} from '@testing-library/react'
import {act, createRef} from 'react'
import {createRoot, type Root} from 'react-dom/client'
import {expect, test} from 'vitest'
import type {ChromeMapping} from '@/diffs/lib/theme/chrome-theme-props'
import type {DiffThemeInput} from '@/diffs/lib/theme/diff-theme-props'
import type {ThemeInput} from '@/diffs/lib/theme/theme-source'
import {OverridableThemeSourceProvider} from './contexts/overridable-theme-source-provider'
import {useChromeThemeProps} from './hooks/use-chrome-theme-props'
import {ThemedCodeView} from './themed-code-view'

// jsdom (the vitest environment configured for this app) does not implement
// ResizeObserver; stub it so a mounted CodeView that observes its
// container doesn't throw. Module-level rather than a hook: document/window
// already exist under the jsdom environment, this just fills the one gap.
class MockResizeObserver {
  observe(_target: Element): void {}
  unobserve(_target: Element): void {}
  disconnect(): void {}
}
Object.assign(globalThis, {ResizeObserver: MockResizeObserver})

// React's act() only suppresses its "not wrapped in act" warning when this
// flag is set; jsdom doesn't set it for us.
Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true)

const lightTheme: ThemeLike = {
  name: 'light-theme',
  type: 'light',
  colors: {
    'editor.background': '#ffffff',
    'editor.foreground': '#111111',
    'sideBar.background': '#ffffff',
    'sideBar.foreground': '#111111',
  },
}

const darkTheme: ThemeLike = {
  name: 'dark-theme',
  type: 'dark',
  colors: {
    'editor.background': '#000000',
    'editor.foreground': '#eeeeee',
    'sideBar.background': '#000000',
    'sideBar.foreground': '#eeeeee',
  },
}

const CALLER_OPTIONS: CodeViewProps<undefined, undefined>['options'] = {
  theme: {light: 'old-light', dark: 'old-dark'},
  themeType: 'system',
}
const ACTIVE_THEME_PAIR: DiffThemeInput = {light: 'pierre-light', dark: 'pierre-dark'}
const PER_COMPONENT_THEME_PAIR: ThemeInput = {light: lightTheme, dark: darkTheme}

const themeNameMapping: ChromeMapping = (_chrome, theme) => ({
  '--test-theme-name': theme.name ?? '',
})

function ChromeThemedDiv({theme}: {theme: ThemeInput}) {
  const themeProps = useChromeThemeProps(themeNameMapping, theme)
  return <div data-testid="surface" style={themeProps.style} />
}

// Flushes the microtasks React schedules for effects/state updates so
// assertions can read the settled DOM.
async function flushReact(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}

test('React themed component overrides: ThemedCodeView preserves caller themeType while applying the active theme pair', async () => {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const codeViewRef = createRef<CodeViewHandle<undefined, undefined>>()
  let root: Root | undefined

  await act(async () => {
    root = createRoot(container)
    root.render(
      <ThemedCodeView
        ref={codeViewRef}
        disableWorkerPool
        options={CALLER_OPTIONS}
        theme={ACTIVE_THEME_PAIR}
      />,
    )
    await flushReact()
  })

  expect(codeViewRef.current?.getInstance()).toMatchObject({
    options: {theme: {light: 'pierre-light', dark: 'pierre-dark'}, themeType: 'system'},
  })

  await act(async () => {
    root?.unmount()
    await flushReact()
  })
  container.remove()
})

test('React themed component overrides: per-component theme pairs use the provider color scheme', async () => {
  // given
  render(
    <OverridableThemeSourceProvider theme={darkTheme}>
      <ChromeThemedDiv theme={PER_COMPONENT_THEME_PAIR} />
    </OverridableThemeSourceProvider>,
  )

  // when
  const surface = screen.getByTestId('surface')

  // then
  expect(surface).toHaveStyle('--test-theme-name: dark-theme')
})
