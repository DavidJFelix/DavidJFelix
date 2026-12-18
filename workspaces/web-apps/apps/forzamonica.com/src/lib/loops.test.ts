import {expect, onTestFinished, test, vi} from 'vitest'
import {createLoopsContact} from './loops'

type FetchLike = (...args: Parameters<typeof fetch>) => ReturnType<typeof fetch>

const API_KEY = 'test-api-key'

const stubFetch = (response: Response) => vi.fn<FetchLike>(() => Promise.resolve(response))

function useFakeClock() {
  vi.useFakeTimers()
  onTestFinished(() => {
    vi.useRealTimers()
  })
}

function stubGlobalFetch(respond: FetchLike) {
  vi.stubGlobal('fetch', vi.fn<FetchLike>(respond))
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
}

// Like a real fetch, it fails with the abort reason when the signal fires.
const stalledFetch: FetchLike = (_input, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
  })

test('creates the contact with the bearer key and a source tag', async () => {
  const fetchImpl = stubFetch(new Response('{"success":true,"id":"c1"}', {status: 200}))
  const subscribed = await createLoopsContact(
    {email: 'monica@example.com', apiKey: API_KEY},
    fetchImpl as unknown as typeof fetch,
  )
  expect(subscribed).toBe(true)
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  const [url, init] = fetchImpl.mock.calls[0]
  expect(url).toBe('https://app.loops.so/api/v1/contacts/create')
  expect(init?.method).toBe('POST')
  expect(init?.headers).toEqual({
    Authorization: `Bearer ${API_KEY}`,
    'Content-Type': 'application/json',
  })
  // BACKLOG(david) bro
  // oxlint-disable-next-line typescript/no-base-to-string -- already f'd
  expect(JSON.parse(String(init?.body))).toEqual({
    email: 'monica@example.com',
    source: 'forzamonica.com landing',
  })
})

test('treats an already-subscribed contact (409) as on the list', async () => {
  const fetchImpl = stubFetch(new Response('{"success":false}', {status: 409}))
  const subscribed = await createLoopsContact(
    {email: 'monica@example.com', apiKey: API_KEY},
    fetchImpl as unknown as typeof fetch,
  )
  expect(subscribed).toBe(true)
})

test('resolves false when the API rejects the request', async () => {
  const fetchImpl = stubFetch(new Response('{"success":false}', {status: 401}))
  const subscribed = await createLoopsContact(
    {email: 'monica@example.com', apiKey: API_KEY},
    fetchImpl as unknown as typeof fetch,
  )
  expect(subscribed).toBe(false)
})

test('resolves false when the network fails', async () => {
  const fetchImpl = vi.fn<FetchLike>(() => Promise.reject(new TypeError('network down')))
  const subscribed = await createLoopsContact(
    {email: 'monica@example.com', apiKey: API_KEY},
    fetchImpl as unknown as typeof fetch,
  )
  expect(subscribed).toBe(false)
})

test('resolves false when Loops does not answer within 10 seconds', async () => {
  useFakeClock()
  stubGlobalFetch(stalledFetch)
  const subscribed = createLoopsContact({email: 'monica@example.com', apiKey: API_KEY})
  const settled = vi.fn<(subscribed: boolean) => void>()
  void subscribed.then(settled)

  await vi.advanceTimersByTimeAsync(9_999)
  expect(settled).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)

  await expect(subscribed).resolves.toBe(false)
})

test('leaves no timer behind once Loops answers', async () => {
  useFakeClock()
  stubGlobalFetch(() => Promise.resolve(new Response('{"success":true}', {status: 200})))
  await createLoopsContact({email: 'monica@example.com', apiKey: API_KEY})
  expect(vi.getTimerCount()).toBe(0)
})

test('resolves false without fetching when no API key is configured', async () => {
  const fetchImpl = stubFetch(new Response('{"success":true}', {status: 200}))
  const subscribed = await createLoopsContact(
    {email: 'monica@example.com', apiKey: undefined},
    fetchImpl as unknown as typeof fetch,
  )
  expect(subscribed).toBe(false)
  expect(fetchImpl).not.toHaveBeenCalled()
})
