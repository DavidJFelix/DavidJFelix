import {cleanup, render} from '@testing-library/react'
import {expect, onTestFinished, test} from 'vitest'
import {createFlagHooks} from './react'

type Name = 'first' | 'second'

const {FlagsProvider, useIsFlagOn} = createFlagHooks<Name>()

function FlagStates() {
  return (
    <ul>
      <li>{`first ${useIsFlagOn('first') ? 'on' : 'off'}`}</li>
      <li>{`second ${useIsFlagOn('second') ? 'on' : 'off'}`}</li>
    </ul>
  )
}

const ONLY_SECOND: readonly Name[] = ['second']

test('useIsFlagOn gives off for every flag outside a provider', () => {
  onTestFinished(cleanup)
  const view = render(<FlagStates />)

  expect(view.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'first off',
    'second off',
  ])
})

test('useIsFlagOn gives on only for the flags that the provider turns on', () => {
  onTestFinished(cleanup)
  const view = render(
    <FlagsProvider on={ONLY_SECOND}>
      <FlagStates />
    </FlagsProvider>,
  )

  expect(view.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'first off',
    'second on',
  ])
})
