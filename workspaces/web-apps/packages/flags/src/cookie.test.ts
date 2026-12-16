import {expect, test, vi} from 'vitest'
import {cookieOverrideStore, flagOverridesSetCookie, fromCookie} from './cookie'
import {FLAG_OVERRIDES_COOKIE} from './flags'

const YEAR_SECONDS = 365 * 24 * 60 * 60

function requestWithCookie(cookie: string | undefined): Request {
  return new Request('https://example.com/', {headers: cookie === undefined ? {} : {cookie}})
}

test.each([
  ['no cookie header', undefined, undefined],
  ['other cookies only', 'theme=dark; =orphan; flag', undefined],
  [
    'the overrides cookie among others',
    `theme=dark; ${FLAG_OVERRIDES_COOKIE} = abc ; other=1`,
    'abc',
  ],
] as const)('fromCookie reads a request with %s', (_name, cookie, value) => {
  expect(fromCookie()(requestWithCookie(cookie))).toBe(value)
})

test('fromCookie reads the cookie with the name that it gets', () => {
  expect(fromCookie({name: 'mine'})(requestWithCookie(`${FLAG_OVERRIDES_COOKIE}=a; mine=b`))).toBe(
    'b',
  )
})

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

test('cookieOverrideStore reads nothing when the cookie is missing', async () => {
  stubCookieStore()

  expect(await cookieOverrideStore().read()).toBeUndefined()
})

test('cookieOverrideStore keeps the value in the cookie for a year', async () => {
  const {cookies, set} = stubCookieStore()
  const store = cookieOverrideStore()
  const now = Date.now()

  await store.write('abc')

  expect(await store.read()).toBe('abc')
  expect(cookies.get(FLAG_OVERRIDES_COOKIE)).toBe('abc')
  const options = set.mock.calls[0]?.[0]
  expect(options).toMatchObject({path: '/', sameSite: 'lax'})
  expect(Number(options?.expires) - now).toBeGreaterThanOrEqual(YEAR_SECONDS * 1000)
})

test('cookieOverrideStore deletes the cookie when the value goes away', async () => {
  const {cookies, remove} = stubCookieStore()
  cookies.set('mine', 'abc')

  await cookieOverrideStore({name: 'mine'}).write(undefined)

  expect(cookies.has('mine')).toBe(false)
  expect(remove).toHaveBeenCalledWith({name: 'mine', path: '/'})
})

test('flagOverridesSetCookie keeps the value for a year on the whole site', () => {
  expect(flagOverridesSetCookie({value: 'abc'})).toBe(
    `${FLAG_OVERRIDES_COOKIE}=abc; Path=/; Max-Age=${YEAR_SECONDS}; SameSite=Lax; Secure`,
  )
})

test('flagOverridesSetCookie removes the cookie when the value goes away', () => {
  expect(flagOverridesSetCookie({value: undefined, name: 'mine'})).toBe(
    'mine=; Path=/; Max-Age=0; SameSite=Lax; Secure',
  )
})
