import {anything, assert, boolean, property, record} from 'fast-check'
import {expect, test} from 'vitest'
import {
  decodeFlagOverrides,
  encodeFlagOverrides,
  evaluateFlags,
  type FlagDefinitions,
  type FlagOverrideSource,
  type FlagOverrideStore,
  flagNamesOf,
  readFlagOverrides,
  resolveFlags,
  saveFlagOverride,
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

test('decodeFlagOverrides keeps only flags of the list with true or false, whatever the cookie holds', async () => {
  await assert(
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

test('decodeFlagOverrides reads what encodeFlagOverrides wrote', async () => {
  const overridesArbitrary = record(
    {'local-only': boolean(), everywhere: boolean(), nowhere: boolean()},
    {requiredKeys: []},
  )

  await assert(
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
  expect(evaluateFlags({definitions: DEFINITIONS, environment, overrides: new Map()})).toEqual(on)
})

test('evaluateFlags lets an override win over the default in both directions', () => {
  const overrides = new Map<Name, boolean>([
    ['everywhere', false],
    ['nowhere', true],
  ])

  expect(evaluateFlags({definitions: DEFINITIONS, environment: 'production', overrides})).toEqual([
    'nowhere',
  ])
})

function sourceOf(header: string): FlagOverrideSource {
  return (request) => request.headers.get(header) ?? undefined
}

test('resolveFlags gives the defaults of the environment when no source has overrides', () => {
  const request = new Request('https://example.com/')

  expect(
    resolveFlags({
      request,
      definitions: DEFINITIONS,
      environment: 'local',
      sources: [sourceOf('a')],
    }),
  ).toEqual(['local-only', 'everywhere'])
})

test('resolveFlags lets the first source that sets a flag win', () => {
  const request = new Request('https://example.com/', {
    headers: {a: encode({nowhere: true}), b: encode({nowhere: false, everywhere: false})},
  })

  expect(
    resolveFlags({
      request,
      definitions: DEFINITIONS,
      environment: 'preview',
      sources: [sourceOf('a'), sourceOf('b')],
    }),
  ).toEqual(['nowhere'])
})

function memoryStore(value?: string): FlagOverrideStore & {value: string | undefined} {
  const store = {
    value,
    read: () => Promise.resolve(store.value),
    write: (next: string | undefined) => {
      store.value = next
      return Promise.resolve()
    },
  }
  return store
}

test('readFlagOverrides lets the first store that sets a flag win', async () => {
  const stores = [
    memoryStore(encode({nowhere: true})),
    memoryStore(),
    memoryStore(encode({nowhere: false, everywhere: false})),
  ]

  expect(await readFlagOverrides({definitions: DEFINITIONS, stores})).toEqual(
    new Map([
      ['nowhere', true],
      ['everywhere', false],
    ]),
  )
})

test('readFlagOverrides gives no overrides for a store that fails to read', async () => {
  const failing: FlagOverrideStore = {
    read: () => Promise.reject(new DOMException('blocked', 'SecurityError')),
    write: () => Promise.resolve(),
  }
  const stores = [failing, memoryStore(encode({nowhere: true}))]

  expect(await readFlagOverrides({definitions: DEFINITIONS, stores})).toEqual(
    new Map([['nowhere', true]]),
  )
})

test('saveFlagOverride keeps a value that differs from the default, beside the others', async () => {
  const store = memoryStore(encode({nowhere: true}))

  await saveFlagOverride({
    definitions: DEFINITIONS,
    environment: 'production',
    store,
    name: 'everywhere',
    isOn: false,
  })

  expect(decodeFlagOverrides({value: store.value, definitions: DEFINITIONS})).toEqual(
    new Map([
      ['nowhere', true],
      ['everywhere', false],
    ]),
  )
})

test('saveFlagOverride clears the store when the last override goes back to its default', async () => {
  const store = memoryStore(encode({nowhere: true}))

  await saveFlagOverride({
    definitions: DEFINITIONS,
    environment: 'production',
    store,
    name: 'nowhere',
    isOn: false,
  })

  expect(store.value).toBeUndefined()
})

test('saveFlagOverride keeps both values when two saves overlap', async () => {
  const store = memoryStore()

  await Promise.all([
    saveFlagOverride({
      definitions: DEFINITIONS,
      environment: 'production',
      store,
      name: 'nowhere',
      isOn: true,
    }),
    saveFlagOverride({
      definitions: DEFINITIONS,
      environment: 'production',
      store,
      name: 'everywhere',
      isOn: false,
    }),
  ])

  expect(decodeFlagOverrides({value: store.value, definitions: DEFINITIONS})).toEqual(
    new Map([
      ['nowhere', true],
      ['everywhere', false],
    ]),
  )
})

test('saveFlagOverride still saves after the save before it fails', async () => {
  const store = memoryStore()
  const failingStore: FlagOverrideStore = {
    read: store.read,
    write: () => Promise.reject(new Error('blocked')),
  }

  const failed = saveFlagOverride({
    definitions: DEFINITIONS,
    environment: 'production',
    store: failingStore,
    name: 'nowhere',
    isOn: true,
  })
  const saved = saveFlagOverride({
    definitions: DEFINITIONS,
    environment: 'production',
    store,
    name: 'everywhere',
    isOn: false,
  })

  await expect(failed).rejects.toThrow('blocked')
  await saved
  expect(decodeFlagOverrides({value: store.value, definitions: DEFINITIONS})).toEqual(
    new Map([['everywhere', false]]),
  )
})
