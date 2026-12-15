import {expect, test, vi} from 'vitest'
import {saveFlagOverride} from './browser'
import {
  decodeFlagOverrides,
  encodeFlagOverrides,
  FLAG_OVERRIDES_COOKIE,
  type FlagDefinitions,
} from './flags'

type Name = 'first' | 'second'

const DEFINITIONS: FlagDefinitions<Name> = {
  first: {description: 'First', defaults: {local: true, preview: true, production: false}},
  second: {description: 'Second', defaults: {local: false, preview: false, production: false}},
}

const YEAR_MS = 365 * 24 * 60 * 60 * 1000

function stubCookieStore() {
  const cookies = new Map<string, string>()
  const set = vi.fn<(options: CookieInit) => Promise<void>>((options) => {
    cookies.set(options.name, options.value)
    return Promise.resolve()
  })
  const remove = vi.fn<(options: CookieStoreDeleteOptions) => Promise<void>>((options) => {
    cookies.delete(options.name)
    return Promise.resolve()
  })
  vi.stubGlobal('cookieStore', {
    get: (name: string) =>
      Promise.resolve(cookies.has(name) ? {name, value: cookies.get(name)} : null),
    set,
    delete: remove,
  })
  return {cookies, set, remove}
}

function readSavedOverrides(cookies: ReadonlyMap<string, string>): ReadonlyMap<Name, boolean> {
  return decodeFlagOverrides({value: cookies.get(FLAG_OVERRIDES_COOKIE), definitions: DEFINITIONS})
}

test('saveFlagOverride keeps a value that differs from the default for a year, beside the others', async () => {
  const {cookies, set} = stubCookieStore()
  cookies.set(FLAG_OVERRIDES_COOKIE, encodeFlagOverrides<Name>({second: true}))
  const now = Date.now()

  await saveFlagOverride({
    definitions: DEFINITIONS,
    environment: 'production',
    name: 'first',
    isOn: true,
  })

  expect(readSavedOverrides(cookies)).toEqual(
    new Map([
      ['second', true],
      ['first', true],
    ]),
  )
  const options = set.mock.calls[0]?.[0]
  expect(options).toMatchObject({path: '/', sameSite: 'lax'})
  expect(Number(options?.expires) - now).toBeGreaterThanOrEqual(YEAR_MS)
})

test('saveFlagOverride deletes the cookie when the last override goes back to its default', async () => {
  const {cookies, remove} = stubCookieStore()
  cookies.set(FLAG_OVERRIDES_COOKIE, encodeFlagOverrides<Name>({first: false}))

  await saveFlagOverride({
    definitions: DEFINITIONS,
    environment: 'preview',
    name: 'first',
    isOn: true,
  })

  expect(cookies.has(FLAG_OVERRIDES_COOKIE)).toBe(false)
  expect(remove).toHaveBeenCalledWith({name: FLAG_OVERRIDES_COOKIE, path: '/'})
})

test('saveFlagOverride keeps both values when two saves overlap', async () => {
  const {cookies} = stubCookieStore()

  await Promise.all([
    saveFlagOverride({
      definitions: DEFINITIONS,
      environment: 'production',
      name: 'first',
      isOn: true,
    }),
    saveFlagOverride({
      definitions: DEFINITIONS,
      environment: 'production',
      name: 'second',
      isOn: true,
    }),
  ])

  expect(readSavedOverrides(cookies)).toEqual(
    new Map([
      ['first', true],
      ['second', true],
    ]),
  )
})

test('saveFlagOverride still saves after the save before it fails', async () => {
  const {cookies, set} = stubCookieStore()
  set.mockRejectedValueOnce(new Error('blocked'))

  const failed = saveFlagOverride({
    definitions: DEFINITIONS,
    environment: 'production',
    name: 'first',
    isOn: true,
  })
  const saved = saveFlagOverride({
    definitions: DEFINITIONS,
    environment: 'production',
    name: 'second',
    isOn: true,
  })

  await expect(failed).rejects.toThrow('blocked')
  await saved
  expect(readSavedOverrides(cookies)).toEqual(new Map([['second', true]]))
})
