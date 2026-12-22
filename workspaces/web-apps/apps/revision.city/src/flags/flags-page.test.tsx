import '@testing-library/jest-dom/vitest'
import {act, fireEvent, render, screen, within} from '@testing-library/react'
import {expect, test, vi} from 'vitest'
import {FLAG_NAMES, FLAGS} from './flags'
import {FlagsProvider} from './flags-context'
import {type FlagChange, FlagsPage, FlagsView} from './flags-page'

function rowOf(name: string): HTMLElement {
  const row = screen
    .getAllByRole('listitem')
    .find((item) => within(item).queryByRole('checkbox', {name}) !== null)
  if (row === undefined) {
    throw new Error('The switch is not in a row')
  }
  return row
}

test('FlagsView shows each flag with its description and its default in this environment', () => {
  render(
    <FlagsView
      environment="production"
      hasSaveFailed={false}
      onFlagChange={vi.fn<(change: FlagChange) => void>()}
    />,
  )

  for (const name of FLAG_NAMES) {
    const checkbox = screen.getByRole('checkbox', {name})
    const row = within(rowOf(name))
    const isOnByDefault = FLAGS[name].defaults.production
    expect(checkbox).not.toBeChecked()
    expect(row.getByText(FLAGS[name].description)).toBeInTheDocument()
    expect(
      row.getByText(`${isOnByDefault ? 'On' : 'Off'} by default in production.`),
    ).toBeInTheDocument()
  }
})

test('FlagsView says which flags this browser turned on', () => {
  render(
    <FlagsProvider on={FLAG_NAMES}>
      <FlagsView
        environment="production"
        hasSaveFailed={false}
        onFlagChange={vi.fn<(change: FlagChange) => void>()}
      />
    </FlagsProvider>,
  )

  for (const name of FLAG_NAMES) {
    const checkbox = screen.getByRole('checkbox', {name})
    const row = within(rowOf(name))
    expect(checkbox).toBeChecked()
    expect(
      row.getByText(
        FLAGS[name].defaults.production
          ? 'On by default in production.'
          : 'Off by default in production. Turned on in this browser.',
      ),
    ).toBeInTheDocument()
  }
})

test('FlagsView asks to flip a flag when its switch changes', async () => {
  const onFlagChange = vi.fn<(change: FlagChange) => void>()
  render(<FlagsView environment="local" hasSaveFailed={false} onFlagChange={onFlagChange} />)
  // The Ark switch finds its parts one animation frame after it mounts.
  await act(() => new Promise((resolve) => requestAnimationFrame(resolve)))

  await act(async () => {
    for (const name of FLAG_NAMES) {
      fireEvent.click(screen.getByRole('checkbox', {name}))
    }
  })

  expect(onFlagChange.mock.calls).toEqual(FLAG_NAMES.map((name) => [{name, isOn: true}]))
})

test('FlagsPage says so when this browser refuses to save a flag', async () => {
  vi.stubGlobal('cookieStore', {
    get: vi.fn<() => Promise<null>>(() => Promise.reject(new Error('Cookies are blocked'))),
  })
  render(<FlagsPage />)
  await act(() => new Promise((resolve) => requestAnimationFrame(resolve)))

  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('checkbox', {name: FLAG_NAMES[0]}))

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Couldn’t save the flag in this browser. Allow cookies for this site, then try again.',
  )
})
