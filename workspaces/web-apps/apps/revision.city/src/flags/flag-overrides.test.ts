import {anything, assert, boolean, property, record} from 'fast-check'
import {expect, test} from 'vitest'
import {decodeFlagOverrides, encodeFlagOverrides} from './flag-overrides'
import {FLAG_NAMES, FLAGS, type FlagDefinitions} from './flags'

const DEFINITIONS: FlagDefinitions<'first' | 'second'> = {
  first: {description: 'First', defaults: {local: true, preview: true, production: false}},
  second: {description: 'Second', defaults: {local: false, preview: false, production: false}},
}

function encode(value: unknown): string {
  return encodeURIComponent(JSON.stringify(value))
}

test('decodeFlagOverrides gives no overrides without a cookie', () => {
  expect(decodeFlagOverrides({value: undefined, definitions: DEFINITIONS})).toEqual(new Map())
})

test('decodeFlagOverrides reads true and false for known flags', () => {
  const value = encode({first: false, second: true})

  expect(decodeFlagOverrides({value, definitions: DEFINITIONS})).toEqual(
    new Map([
      ['first', false],
      ['second', true],
    ]),
  )
})

test('decodeFlagOverrides drops unknown flags and values that are not true or false', () => {
  const value = encode({first: 'yes', second: true, removed: true, toString: true})

  expect(decodeFlagOverrides({value, definitions: DEFINITIONS})).toEqual(
    new Map([['second', true]]),
  )
})

test.each([
  ['text that is not JSON', 'not json'],
  ['a broken percent escape', '%E0%A4%A'],
  ['a JSON value that is not an object', encode(true)],
])('decodeFlagOverrides gives no overrides for %s', (_name, value) => {
  expect(decodeFlagOverrides({value, definitions: DEFINITIONS})).toEqual(new Map())
})

test('decodeFlagOverrides keeps only known flags with true or false, whatever the cookie holds', () => {
  assert(
    property(anything(), (value) => {
      const overrides = decodeFlagOverrides({value: encode(value), definitions: DEFINITIONS})

      expect(
        [...overrides].every(
          ([name, isOn]) => Object.hasOwn(DEFINITIONS, name) && typeof isOn === 'boolean',
        ),
      ).toBe(true)
    }),
  )
})

test('decodeFlagOverrides reads what encodeFlagOverrides wrote', () => {
  const overridesArbitrary = record(
    Object.fromEntries(FLAG_NAMES.map((name) => [name, boolean()])),
    {
      requiredKeys: [],
    },
  )

  assert(
    property(overridesArbitrary, (overrides) => {
      expect(
        decodeFlagOverrides({value: encodeFlagOverrides(overrides), definitions: FLAGS}),
      ).toEqual(new Map(Object.entries(overrides)))
    }),
  )
})
