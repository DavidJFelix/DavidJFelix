import {act, renderHook} from '@testing-library/react'
import {expect, onTestFinished, test, vi} from 'vitest'

import {docsThemeCatalog} from '@/diffs/components/theme-catalog'

import {useThemeCycle} from './use-theme-cycle'

const lightThemes = docsThemeCatalog.getThemeNames({colorScheme: 'light'})
const darkThemes = docsThemeCatalog.getThemeNames({colorScheme: 'dark'})

function mount() {
  vi.useFakeTimers()
  const setLightThemeName = vi.fn<(theme: string) => void>()
  const setColorMode = vi.fn<(mode: string) => void>()
  const view = renderHook(
    ({lightThemeName}) =>
      useThemeCycle({
        lightThemeName,
        darkThemeName: darkThemes[0],
        resolvedThemeMode: 'light',
        setLightThemeName,
        setDarkThemeName: vi.fn<(theme: string) => void>(),
        setColorMode,
      }),
    {initialProps: {lightThemeName: lightThemes[0]}},
  )
  onTestFinished(() => {
    vi.useRealTimers()
  })
  return {view, setColorMode, setLightThemeName}
}

test('a toggle shows the next theme at once, then one more theme each step', () => {
  const {view, setColorMode, setLightThemeName} = mount()

  act(() => {
    view.result.current.toggleCycle()
  })
  act(() => {
    vi.advanceTimersByTime(3000)
  })

  expect(view.result.current.cycling).toBe(true)
  expect(setLightThemeName.mock.calls).toEqual([[lightThemes[1]], [lightThemes[2]]])
  expect(setColorMode).toHaveBeenLastCalledWith('light')
})

test('a stop ends the steps', () => {
  const {view, setLightThemeName} = mount()
  act(() => {
    view.result.current.toggleCycle()
  })

  act(() => {
    view.result.current.toggleCycle()
  })
  act(() => {
    vi.advanceTimersByTime(10_000)
  })

  expect(view.result.current.cycling).toBe(false)
  expect(setLightThemeName).toHaveBeenCalledOnce()
})

test('the controls keep their identity when the theme changes', () => {
  const {view} = mount()
  const controls = view.result.current

  view.rerender({lightThemeName: lightThemes[4]})

  expect(view.result.current).toBe(controls)
})

test('a toggle reads the theme of the latest render', () => {
  const {view, setLightThemeName} = mount()
  view.rerender({lightThemeName: lightThemes[4]})

  act(() => {
    view.result.current.toggleCycle()
  })

  expect(setLightThemeName).toHaveBeenCalledWith(lightThemes[5])
})
