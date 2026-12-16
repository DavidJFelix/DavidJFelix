import {expect, test, vi} from 'vitest'
import {createFlagFetch, type FlagFetch} from './fetch'
import {
  decodeFlagOverrides,
  encodeFlagOverrides,
  FLAG_OVERRIDES_HEADER,
  type FlagDefinitions,
  type FlagOverrideStore,
} from './flags'

type Name = 'first' | 'second'

const DEFINITIONS: FlagDefinitions<Name> = {
  first: {description: 'First', defaults: {local: true, preview: true, production: false}},
  second: {description: 'Second', defaults: {local: false, preview: false, production: false}},
}

function storeOf(value: string | undefined): FlagOverrideStore {
  return {read: () => Promise.resolve(value), write: () => Promise.resolve()}
}

function recordingFetch() {
  return vi.fn<FlagFetch>(() => Promise.resolve(new Response('ok')))
}

function sentOverrides(send: ReturnType<typeof recordingFetch>, header = FLAG_OVERRIDES_HEADER) {
  const init = send.mock.calls[0]?.[1]
  return decodeFlagOverrides({
    value: new Headers(init?.headers).get(header) ?? undefined,
    definitions: DEFINITIONS,
  })
}

test('createFlagFetch sends the overrides of every store, the first store winning', async () => {
  const send = recordingFetch()
  const flagFetch = createFlagFetch({
    definitions: DEFINITIONS,
    stores: [
      storeOf(encodeFlagOverrides<Name>({first: true})),
      storeOf(encodeFlagOverrides<Name>({first: false, second: true})),
    ],
    fetch: send,
  })

  await flagFetch('https://example.com/api', {headers: {accept: 'application/json'}})

  expect(sentOverrides(send)).toEqual(
    new Map([
      ['first', true],
      ['second', true],
    ]),
  )
  expect(new Headers(send.mock.calls[0]?.[1]?.headers).get('accept')).toBe('application/json')
})

test('createFlagFetch keeps the headers of a Request and uses the header name that it gets', async () => {
  const send = recordingFetch()
  const flagFetch = createFlagFetch({
    definitions: DEFINITIONS,
    stores: [storeOf(encodeFlagOverrides<Name>({second: true}))],
    fetch: send,
    header: 'x-mine',
  })

  await flagFetch(new Request('https://example.com/api', {headers: {accept: 'text/plain'}}))

  expect(sentOverrides(send, 'x-mine')).toEqual(new Map([['second', true]]))
  expect(new Headers(send.mock.calls[0]?.[1]?.headers).get('accept')).toBe('text/plain')
})

test('createFlagFetch sends a request unchanged when there are no overrides', async () => {
  const send = vi.fn<FlagFetch>(() => Promise.resolve(new Response('ok')))
  vi.stubGlobal('fetch', send)
  const flagFetch = createFlagFetch({definitions: DEFINITIONS, stores: [storeOf(undefined)]})
  const init: RequestInit = {method: 'POST'}

  await flagFetch('https://example.com/api', init)

  expect(send).toHaveBeenCalledWith('https://example.com/api', init)
})

test('createFlagFetch adds the header to a bare URL', async () => {
  const send = recordingFetch()
  const flagFetch = createFlagFetch({
    definitions: DEFINITIONS,
    stores: [storeOf(encodeFlagOverrides<Name>({first: false}))],
    fetch: send,
  })

  await flagFetch(new URL('https://example.com/api'))

  expect(sentOverrides(send)).toEqual(new Map([['first', false]]))
})

test('createFlagFetch still sends the request when a store fails to read', async () => {
  const send = recordingFetch()
  const failing: FlagOverrideStore = {
    read: () => Promise.reject(new ReferenceError('cookieStore is not defined')),
    write: () => Promise.resolve(),
  }
  const flagFetch = createFlagFetch({
    definitions: DEFINITIONS,
    stores: [failing, storeOf(encodeFlagOverrides<Name>({second: true}))],
    fetch: send,
  })

  await flagFetch('https://example.com/api')

  expect(sentOverrides(send)).toEqual(new Map([['second', true]]))
})
