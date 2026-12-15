import '@testing-library/jest-dom/vitest'
import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {useCallback, useState} from 'react'
import {expect, onTestFinished, test, vi} from 'vitest'

import type {DiffView} from '@/diffs/state/diff-view-store'
import {DiffViewPanel, DiffViewTabs} from './diff-view-tabs'

interface TabsHarnessProps {
  onViewOpened: (view: DiffView) => void
}

function TabsHarness({onViewOpened}: TabsHarnessProps) {
  const [activeView, setActiveView] = useState<DiffView>('full')
  const handleViewOpened = useCallback(
    (view: DiffView) => {
      onViewOpened(view)
      setActiveView(view)
    },
    [onViewOpened],
  )
  return (
    <DiffViewTabs activeView={activeView} onViewOpened={handleViewOpened}>
      <DiffViewPanel view="full">Every line of every file</DiffViewPanel>
      <DiffViewPanel view="semantic">What the diff changes</DiffViewPanel>
    </DiffViewTabs>
  )
}

function renderTabs() {
  const onViewOpened = vi.fn<(view: DiffView) => void>()
  render(<TabsHarness onViewOpened={onViewOpened} />)
  onTestFinished(cleanup)
  return {onViewOpened}
}

// fireEvent sends only the key event. A browser clicks a focused button on
// Enter or Space when no handler cancels the key, so do the same here.
function pressKey(element: HTMLElement, key: string) {
  if (fireEvent.keyDown(element, {key})) {
    fireEvent.click(element)
  }
}

function expectSelectedView(label: string, otherLabel: string) {
  expect(screen.getByRole('tab', {name: label})).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByRole('tab', {name: otherLabel})).toHaveAttribute('aria-selected', 'false')
  expect(screen.getByRole('tabpanel', {name: label})).not.toHaveAttribute('inert')
}

test('the tab list names both views and selects the full diff at the start', () => {
  renderTabs()

  expect(screen.getByRole('tablist', {name: 'Diff views'})).toBeInTheDocument()
  expectSelectedView('Full Diff', 'Semantic Diff')
  expect(screen.queryByRole('tabpanel', {name: 'Semantic Diff'})).not.toBeInTheDocument()
})

test('the full diff panel stays in the layout while the semantic diff is open', async () => {
  renderTabs()

  fireEvent.click(screen.getByRole('tab', {name: 'Semantic Diff'}))

  await waitFor(() => {
    expectSelectedView('Semantic Diff', 'Full Diff')
  })
  const fullPanel = screen.getByRole('tabpanel', {name: 'Full Diff'})
  expect(fullPanel).not.toHaveAttribute('hidden')
  expect(fullPanel).toHaveAttribute('inert')
  expect(screen.getByText('Every line of every file')).toBeInTheDocument()
})

test('the semantic diff panel stays mounted after the visitor goes back', async () => {
  renderTabs()
  fireEvent.click(screen.getByRole('tab', {name: 'Semantic Diff'}))
  await waitFor(() => {
    expectSelectedView('Semantic Diff', 'Full Diff')
  })

  fireEvent.click(screen.getByRole('tab', {name: 'Full Diff'}))

  await waitFor(() => {
    expectSelectedView('Full Diff', 'Semantic Diff')
  })
  expect(screen.getByRole('tabpanel', {name: 'Semantic Diff'})).toHaveAttribute('inert')
})

test('a click on a tab opens its view', async () => {
  const {onViewOpened} = renderTabs()

  fireEvent.click(screen.getByRole('tab', {name: 'Semantic Diff'}))

  await waitFor(() => {
    expect(onViewOpened).toHaveBeenCalledWith('semantic')
  })
  expectSelectedView('Semantic Diff', 'Full Diff')
})

test.each([
  {keyName: 'Enter', key: 'Enter'},
  {keyName: 'Space', key: ' '},
])('the $keyName key opens the tab that has the focus', async ({key}) => {
  const {onViewOpened} = renderTabs()
  const semanticTab = screen.getByRole('tab', {name: 'Semantic Diff'})
  act(() => {
    semanticTab.focus()
  })

  pressKey(semanticTab, key)

  await waitFor(() => {
    expect(onViewOpened).toHaveBeenCalledWith('semantic')
  })
  expectSelectedView('Semantic Diff', 'Full Diff')
})

test('the arrow keys move the focus to the other tab but do not open it', async () => {
  const {onViewOpened} = renderTabs()
  const fullTab = screen.getByRole('tab', {name: 'Full Diff'})
  const semanticTab = screen.getByRole('tab', {name: 'Semantic Diff'})
  act(() => {
    fullTab.focus()
  })

  fireEvent.keyDown(fullTab, {key: 'ArrowRight'})
  await waitFor(() => {
    expect(semanticTab).toHaveFocus()
  })
  fireEvent.keyDown(semanticTab, {key: 'ArrowLeft'})
  await waitFor(() => {
    expect(fullTab).toHaveFocus()
  })

  expect(onViewOpened).not.toHaveBeenCalled()
  expectSelectedView('Full Diff', 'Semantic Diff')
  expect(screen.queryByRole('tabpanel', {name: 'Semantic Diff'})).not.toBeInTheDocument()
})
