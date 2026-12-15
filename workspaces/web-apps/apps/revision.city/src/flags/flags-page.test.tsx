import {act, cleanup, render, within} from '@testing-library/react'
import type {ReactElement} from 'react'
import {expect, onTestFinished, test, vi} from 'vitest'
import {FLAG_NAMES, FLAGS} from './flags'
import {FlagsProvider} from './flags-context'
import {type FlagChange, FlagsPage, FlagsView} from './flags-page'

function renderPage(page: ReactElement) {
  onTestFinished(cleanup)
  return render(page)
}

function rowOf(checkbox: HTMLElement): HTMLElement {
  const row = checkbox.closest('li')
  if (row === null) {
    throw new Error('The switch is not in a row')
  }
  return row
}

test('FlagsView shows each flag with its description and its default in this environment', () => {
  const view = renderPage(
    <FlagsView
      environment="production"
      hasSaveFailed={false}
      onFlagChange={vi.fn<(change: FlagChange) => void>()}
    />,
  )

  for (const name of FLAG_NAMES) {
    const checkbox = view.getByRole('checkbox', {name})
    const row = within(rowOf(checkbox))
    const isOnByDefault = FLAGS[name].defaults.production
    expect(checkbox).toHaveProperty('checked', false)
    expect(row.getByText(FLAGS[name].description)).toBeDefined()
    expect(row.getByText(`${isOnByDefault ? 'On' : 'Off'} by default in production.`)).toBeDefined()
  }
})

test('FlagsView says which flags this browser turned on', () => {
  const view = renderPage(
    <FlagsProvider on={FLAG_NAMES}>
      <FlagsView
        environment="production"
        hasSaveFailed={false}
        onFlagChange={vi.fn<(change: FlagChange) => void>()}
      />
    </FlagsProvider>,
  )

  for (const name of FLAG_NAMES) {
    const checkbox = view.getByRole('checkbox', {name})
    const row = within(rowOf(checkbox))
    expect(checkbox).toHaveProperty('checked', true)
    expect(
      row.getByText(
        FLAGS[name].defaults.production
          ? 'On by default in production.'
          : 'Off by default in production. Turned on in this browser.',
      ),
    ).toBeDefined()
  }
})

test('FlagsView asks to flip a flag when its switch changes', async () => {
  const onFlagChange = vi.fn<(change: FlagChange) => void>()
  const view = renderPage(
    <FlagsView environment="local" hasSaveFailed={false} onFlagChange={onFlagChange} />,
  )
  // The Ark switch finds its parts one animation frame after it mounts.
  await act(() => new Promise((resolve) => requestAnimationFrame(resolve)))

  await act(async () => {
    for (const name of FLAG_NAMES) {
      view.getByRole('checkbox', {name}).closest('label')?.click()
    }
  })

  expect(onFlagChange.mock.calls).toEqual(FLAG_NAMES.map((name) => [{name, isOn: true}]))
})

test('FlagsPage says so when this browser refuses to save a flag', async () => {
  vi.stubGlobal('cookieStore', {
    get: vi.fn<() => Promise<null>>(() => Promise.reject(new Error('Cookies are blocked'))),
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const view = renderPage(<FlagsPage />)
  await act(() => new Promise((resolve) => requestAnimationFrame(resolve)))

  expect(view.queryByRole('alert')).toBeNull()
  await act(async () => {
    view.getByRole('checkbox', {name: FLAG_NAMES[0]}).closest('label')?.click()
  })

  expect(view.getByRole('alert').textContent).toBe(
    'Couldn’t save the flag in this browser. Allow cookies for this site, then try again.',
  )
})
