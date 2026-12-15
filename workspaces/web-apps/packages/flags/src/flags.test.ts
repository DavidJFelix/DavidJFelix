import {anything, assert, boolean, property, record} from 'fast-check'
import {expect, test} from 'vitest'
import {
  decodeFlagOverrides,
  encodeFlagOverrides,
  evaluateFlags,
  FLAG_OVERRIDES_COOKIE,
  type FlagDefinitions,
  flagNamesOf,
  resolveFlags,
  withFlagOverride,
} from './flags'

type Name = 'local-only' | 'everywhere' | 'nowhere'

const DEFINITIONS: FlagDefinitions<Name> = {
  'local-only': {description: 'Local', defaults: {local: true, preview: false, production: false}},
  everywhere: {description: 'All', defaults: {local: true, preview: true, production: true}},
  nowhere: {description: 'None', defaults: {local: false, preview: false, production: false}},
}

function encode(value: unknown): string {
  return encodeURIComponent(JSON.stringify(value))
}

test('flagNamesOf gives the names in the order of the list', () => {
  expect(flagNamesOf(DEFINITIONS)).toEqual(['local-only', 'everywhere', 'nowhere'])
})

test('decodeFlagOverrides gives no overrides without a cookie', () => {
  expect(decodeFlagOverrides({value: undefined, definitions: DEFINITIONS})).toEqual(new Map())
})

test('decodeFlagOverrides reads true and false for flags of the list', () => {
  const value = encode({everywhere: false, nowhere: true})

  expect(decodeFlagOverrides({value, definitions: DEFINITIONS})).toEqual(
    new Map([
      ['everywhere', false],
      ['nowhere', true],
    ]),
  )
})

test('decodeFlagOverrides drops unknown flags and values that are not true or false', () => {
  const value = encode({everywhere: 'yes', nowhere: true, removed: true, toString: true})

  expect(decodeFlagOverrides({value, definitions: DEFINITIONS})).toEqual(
    new Map([['nowhere', true]]),
  )
})

test.each([
  ['text that is not JSON', 'not json'],
  ['a broken percent escape', '%E0%A4%A'],
  ['a JSON value that is not an object', encode(true)],
  ['JSON null', encode(null)],
])('decodeFlagOverrides gives no overrides for %s', (_name, value) => {
  expect(decodeFlagOverrides({value, definitions: DEFINITIONS})).toEqual(new Map())
})

test('decodeFlagOverrides keeps only flags of the list with true or false, whatever the cookie holds', () => {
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
    {'local-only': boolean(), everywhere: boolean(), nowhere: boolean()},
    {requiredKeys: []},
  )

  assert(
    property(overridesArbitrary, (overrides) => {
      expect(
        decodeFlagOverrides({
          value: encodeFlagOverrides<Name>(overrides),
          definitions: DEFINITIONS,
        }),
      ).toEqual(new Map(Object.entries(overrides)))
    }),
  )
})

test('withFlagOverride keeps an override that differs from the default', () => {
  const overrides = new Map<Name, boolean>([['nowhere', true]])

  expect(
    withFlagOverride({overrides, name: 'everywhere', isOn: false, isOnByDefault: true}),
  ).toEqual(
    new Map([
      ['nowhere', true],
      ['everywhere', false],
    ]),
  )
})

test('withFlagOverride drops an override that matches the default', () => {
  const overrides = new Map<Name, boolean>([
    ['everywhere', false],
    ['nowhere', true],
  ])

  expect(
    withFlagOverride({overrides, name: 'everywhere', isOn: true, isOnByDefault: true}),
  ).toEqual(new Map([['nowhere', true]]))
})

test.each([
  ['local', ['local-only', 'everywhere']],
  ['preview', ['everywhere']],
  ['production', ['everywhere']],
] as const)('evaluateFlags turns on the flags whose default is on in %s', (environment, on) => {
  expect(evaluateFlags({definitions: DEFINITIONS, environment, overrides: new Map()})).toEqual(
    new Set(on),
  )
})

test('evaluateFlags lets an override win over the default in both directions', () => {
  const overrides = new Map<Name, boolean>([
    ['everywhere', false],
    ['nowhere', true],
  ])

  expect(evaluateFlags({definitions: DEFINITIONS, environment: 'production', overrides})).toEqual(
    new Set(['nowhere']),
  )
})

function requestWithCookie(cookie: string | undefined): Request {
  return new Request('https://example.com/', {headers: cookie === undefined ? {} : {cookie}})
}

test.each([
  ['no cookie header', undefined, ['everywhere']],
  ['other cookies only', 'theme=dark; =orphan; flag', ['everywhere']],
  [
    'the overrides cookie among others',
    `theme=dark; ${FLAG_OVERRIDES_COOKIE} = ${encode({everywhere: false, nowhere: true})} ; other=1`,
    ['nowhere'],
  ],
] as const)('resolveFlags reads a request with %s', (_name, cookie, on) => {
  const request = requestWithCookie(cookie)

  expect(resolveFlags({request, definitions: DEFINITIONS, environment: 'preview'})).toEqual(
    new Set(on),
  )
})
