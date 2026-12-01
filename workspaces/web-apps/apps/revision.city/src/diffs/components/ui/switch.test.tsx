import {act} from 'react'
import {createRoot} from 'react-dom/client'
import {expect, test, vi} from 'vitest'

import {Switch} from './switch'

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true)

async function renderSwitch(checked: boolean) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const onCheckedChange = vi.fn<(checked: boolean) => void>()
  await act(async () => {
    root.render(
      <Switch checked={checked} onCheckedChange={onCheckedChange}>
        Word wrap
      </Switch>,
    )
    // The zag-js switch finds its rendered parts one animation frame after it
    // mounts. Wait for that frame in act, so that React does that update before
    // jsdom closes the window.
    await new Promise((resolve) => requestAnimationFrame(resolve))
  })
  const input = container.querySelector('input')
  if (input === null) {
    throw new Error('the switch rendered no input')
  }
  const unmount = () => {
    act(() => root.unmount())
    container.remove()
  }
  return {container, input, onCheckedChange, unmount}
}

test('a click on the label reports the opposite state', async () => {
  const {container, onCheckedChange, unmount} = await renderSwitch(false)
  const label = container.querySelector('label')

  await act(async () => {
    label?.click()
  })

  expect(onCheckedChange).toHaveBeenCalledWith(true)
  unmount()
})

test('the input is a named switch that shows the checked state', async () => {
  const {container, input, unmount} = await renderSwitch(true)

  expect(input.checked).toBe(true)
  expect(input.labels?.[0]?.textContent).toBe('Word wrap')
  expect(container.querySelector('[data-part="control"]')?.getAttribute('data-state')).toBe(
    'checked',
  )
  unmount()
})
