import {expect, onTestFinished, test, vi} from 'vitest'

import {StorefrontError, storefrontQuery} from './client'

vi.mock('./config', () => ({
  storefrontConfig: () => Promise.resolve({url: 'https://shop.test/api', token: 'test-token'}),
}))

type FetchLike = (...args: Parameters<typeof fetch>) => ReturnType<typeof fetch>

const QUERY = 'query Shop { shop { name } }'

function useFakeClock() {
  vi.useFakeTimers()
  onTestFinished(() => {
    vi.useRealTimers()
  })
}

function stubFetch(respond: FetchLike) {
  const fetchSpy = vi.fn<FetchLike>(respond)
  vi.stubGlobal('fetch', fetchSpy)
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  return fetchSpy
}

// Like a real fetch, the fakes below fail with the abort reason when the signal fires.
function onAbort(init: RequestInit | undefined, fail: (reason: unknown) => void) {
  init?.signal?.addEventListener('abort', () => fail(init.signal?.reason))
}

const stalledHeaders: FetchLike = (_input, init) =>
  new Promise((_resolve, reject) => onAbort(init, reject))

const stalledBody: FetchLike = (_input, init) =>
  Promise.resolve(
    new Response(
      new ReadableStream({start: (stream) => onAbort(init, (reason) => stream.error(reason))}),
    ),
  )

test.each([
  ['headers', stalledHeaders],
  ['body', stalledBody],
])(
  'a call whose %s stall fails with a StorefrontError after 10 seconds',
  async (_part, respond) => {
    useFakeClock()
    stubFetch(respond)
    const call = storefrontQuery(QUERY)
    const settled = vi.fn<(outcome: unknown) => void>()
    call.then(settled, settled)

    await vi.advanceTimersByTimeAsync(9_999)
    expect(settled).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)

    await expect(call).rejects.toThrow(StorefrontError)
    await expect(call).rejects.toThrow('Storefront API did not answer within 10 seconds')
  },
)

test('a normal call sends the query, returns the data, and leaves no timer behind', async () => {
  useFakeClock()
  const fetchSpy = stubFetch(() => Promise.resolve(Response.json({data: {shop: {name: 'Forza'}}})))

  await expect(storefrontQuery(QUERY, {first: 1})).resolves.toEqual({shop: {name: 'Forza'}})

  expect(vi.getTimerCount()).toBe(0)
  const [url, init] = fetchSpy.mock.calls[0]
  expect(url).toBe('https://shop.test/api')
  expect(init?.method).toBe('POST')
  expect(init?.headers).toEqual({
    'Content-Type': 'application/json',
    'X-Shopify-Storefront-Access-Token': 'test-token',
  })
  expect(init?.body).toBe(JSON.stringify({query: QUERY, variables: {first: 1}}))
  await vi.advanceTimersByTimeAsync(10_000)
  expect(init?.signal?.aborted).toBe(false)
})

test.each<[string, Response, string]>([
  ['an HTTP error', new Response('', {status: 502}), 'Storefront API returned 502'],
  [
    'GraphQL errors',
    Response.json({errors: [{message: 'Throttled'}, {message: 'Try again'}]}),
    'Throttled; Try again',
  ],
  ['an answer with no data', Response.json({}), 'Storefront API returned no data'],
])(
  'a call that gets %s fails as before and leaves no timer behind',
  async (_case, answer, message) => {
    useFakeClock()
    stubFetch(() => Promise.resolve(answer))

    await expect(storefrontQuery(QUERY)).rejects.toThrow(new StorefrontError(message))

    expect(vi.getTimerCount()).toBe(0)
  },
)
