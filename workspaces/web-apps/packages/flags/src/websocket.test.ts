import {expect, test} from 'vitest'
import type {FlagDefinitions} from './flags'
import {readFlagOverridesMessage, toFlagOverridesMessage} from './websocket'

type Name = 'first' | 'second'

const DEFINITIONS: FlagDefinitions<Name> = {
  first: {description: 'First', defaults: {local: true, preview: true, production: false}},
  second: {description: 'Second', defaults: {local: false, preview: false, production: false}},
}

test('readFlagOverridesMessage reads the overrides that toFlagOverridesMessage sends', () => {
  const data = toFlagOverridesMessage<Name>({first: false, second: true})

  expect(readFlagOverridesMessage({data, definitions: DEFINITIONS})).toEqual(
    new Map([
      ['first', false],
      ['second', true],
    ]),
  )
})

test('readFlagOverridesMessage gives no overrides for a flag message with bad overrides', () => {
  const data = JSON.stringify({type: 'flag-overrides', overrides: 7})

  expect(readFlagOverridesMessage({data, definitions: DEFINITIONS})).toEqual(new Map())
})

test.each([
  ['binary data', new ArrayBuffer(2)],
  ['text that is not JSON', 'hello'],
  ['JSON that is not an object', '7'],
  ['a message without a type', '{}'],
  ['a message of another type', JSON.stringify({type: 'chat', overrides: ''})],
])('readFlagOverridesMessage gives undefined for %s', (_name, data) => {
  expect(readFlagOverridesMessage({data, definitions: DEFINITIONS})).toBeUndefined()
})
