import {render} from '@testing-library/react'
import {expect, test} from 'vitest'
import {FLAG_NAMES, type FlagName} from './flags'
import {FlagsProvider, useIsFlagOn} from './flags-context'

function FlagStates() {
  return (
    <ul>
      {FLAG_NAMES.map((name) => (
        <FlagState key={name} name={name} />
      ))}
    </ul>
  )
}

interface FlagStateProps {
  name: FlagName
}

function FlagState({name}: FlagStateProps) {
  return <li>{`${name} ${useIsFlagOn(name) ? 'on' : 'off'}`}</li>
}

test('useIsFlagOn gives off for every flag without a provider', () => {
  const view = render(<FlagStates />)

  for (const name of FLAG_NAMES) {
    expect(view.getByText(`${name} off`)).toBeDefined()
  }
})

test('useIsFlagOn gives on for the flags the provider turns on', () => {
  const view = render(
    <FlagsProvider on={FLAG_NAMES}>
      <FlagStates />
    </FlagsProvider>,
  )

  for (const name of FLAG_NAMES) {
    expect(view.getByText(`${name} on`)).toBeDefined()
  }
})
