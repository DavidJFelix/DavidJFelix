import '@testing-library/jest-dom/vitest'
import {fireEvent, render, screen} from '@testing-library/react'
import {useRef} from 'react'
import {expect, onTestFinished, test, vi} from 'vitest'

import {MOBILE_MEDIA_QUERY, useMobileOverlay} from './use-mobile-overlay'

function stubPhoneWidth(matches: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({matches: matches && query === MOBILE_MEDIA_QUERY})),
  )
}

interface OverlayProps {
  open: boolean
  onClose: () => void
}

// A small copy of the review page: a toggle and a viewer that go inert while
// the overlay is open, and the panel that the hook controls.
function Overlay({open, onClose}: OverlayProps) {
  const panelRef = useRef<HTMLDivElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  useMobileOverlay({open, onClose, panelRef, scrollRef})
  return (
    <>
      <button type="button" inert={open}>
        Toggle
      </button>
      <div data-testid="viewer" inert={open} ref={scrollRef} />
      <div data-testid="panel" ref={panelRef} tabIndex={-1} />
    </>
  )
}

function renderOverlay(props: OverlayProps) {
  return render(<Overlay {...props} />)
}

test('the viewer is inert only while the overlay is open', () => {
  stubPhoneWidth(true)
  const onClose = vi.fn<() => void>()
  const view = renderOverlay({open: false, onClose})
  expect(screen.getByTestId('viewer')).not.toHaveAttribute('inert')

  view.rerender(<Overlay open onClose={onClose} />)
  expect(screen.getByTestId('viewer')).toHaveAttribute('inert')

  view.rerender(<Overlay open={false} onClose={onClose} />)
  expect(screen.getByTestId('viewer')).not.toHaveAttribute('inert')
})

test('opening moves focus into the panel', () => {
  stubPhoneWidth(true)
  const onClose = vi.fn<() => void>()
  const view = renderOverlay({open: false, onClose})
  screen.getByRole('button', {name: 'Toggle'}).focus()

  view.rerender(<Overlay open onClose={onClose} />)

  expect(screen.getByTestId('panel')).toHaveFocus()
})

test('opening focuses the panel without a scroll, so the slide does not jump', () => {
  stubPhoneWidth(true)
  const onClose = vi.fn<() => void>()
  const view = renderOverlay({open: false, onClose})
  const focus = vi.spyOn(screen.getByTestId('panel'), 'focus')

  view.rerender(<Overlay open onClose={onClose} />)

  expect(focus).toHaveBeenCalledWith({preventScroll: true})
})

test('Escape calls onClose, and closing puts focus back on the opener', () => {
  stubPhoneWidth(true)
  const onClose = vi.fn<() => void>()
  const view = renderOverlay({open: false, onClose})
  const toggle = screen.getByRole('button', {name: 'Toggle'})
  toggle.focus()
  view.rerender(<Overlay open onClose={onClose} />)

  fireEvent.keyDown(document, {key: 'Escape'})
  expect(onClose).toHaveBeenCalledOnce()

  view.rerender(<Overlay open={false} onClose={onClose} />)
  expect(toggle).toHaveFocus()
})

test('other keys do not close the overlay', () => {
  stubPhoneWidth(true)
  const onClose = vi.fn<() => void>()
  renderOverlay({open: true, onClose})

  fireEvent.keyDown(document, {key: 'Enter'})

  expect(onClose).not.toHaveBeenCalled()
})

test('opening locks the page and viewer scroll, and closing restores it', () => {
  stubPhoneWidth(true)
  const onClose = vi.fn<() => void>()
  document.body.style.overflow = 'auto'
  document.documentElement.style.overscrollBehavior = 'auto'
  onTestFinished(() => {
    document.body.style.overflow = ''
    document.documentElement.style.overscrollBehavior = ''
  })
  const view = renderOverlay({open: false, onClose})
  const viewer = screen.getByTestId('viewer')
  viewer.style.overflow = 'scroll'

  view.rerender(<Overlay open onClose={onClose} />)
  expect(document.body).toHaveStyle({overflow: 'hidden'})
  expect(document.documentElement).toHaveStyle({overscrollBehavior: 'none'})
  expect(viewer).toHaveStyle({overflow: 'hidden'})

  view.rerender(<Overlay open={false} onClose={onClose} />)
  expect(document.body).toHaveStyle({overflow: 'auto'})
  expect(document.documentElement).toHaveStyle({overscrollBehavior: 'auto'})
  expect(viewer).toHaveStyle({overflow: 'scroll'})
})

test('at desktop width the open flag does nothing', () => {
  stubPhoneWidth(false)
  const onClose = vi.fn<() => void>()
  const view = renderOverlay({open: false, onClose})
  screen.getByRole('button', {name: 'Toggle'}).focus()

  view.rerender(<Overlay open onClose={onClose} />)
  fireEvent.keyDown(document, {key: 'Escape'})

  expect(document.body).not.toHaveStyle({overflow: 'hidden'})
  expect(screen.getByTestId('panel')).not.toHaveFocus()
  expect(onClose).not.toHaveBeenCalled()
})
