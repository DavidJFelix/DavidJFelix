import {render, screen} from '@testing-library/react'
import {expect, test} from 'vitest'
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
  render(<FlagStates />)

  expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'first off',
    'second off',
  ])
})

test('useIsFlagOn gives on only for the flags that the provider turns on', () => {
  render(
    <FlagsProvider on={ONLY_SECOND}>
      <FlagStates />
    </FlagsProvider>,
  )

  expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'first off',
    'second on',
  ])
})
