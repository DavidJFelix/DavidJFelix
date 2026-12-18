import {expect, test, vi} from 'vitest'
import {
  answeringFetch,
  echoingFetch,
  fakeTimeouts,
  stalledFetch,
  streamedRequest,
} from './fake-upstream'
import {POSTHOG_BODY_BYTE_LIMIT, relayToPostHog} from './posthog-relay'
import {POSTHOG_PROXY_PREFIX} from './routes'

const CAPTURE_URL = `https://app.test${POSTHOG_PROXY_PREFIX}/e/`

test.each([
  [
    'the SDK bundle',
    'https://app.test/diag/static/array.js',
    'https://us-assets.i.posthog.com/static/array.js',
  ],
  [
    'remote config',
    'https://app.test/diag/array/phc_a/config.js',
    'https://us-assets.i.posthog.com/array/phc_a/config.js',
  ],
  ['event capture', 'https://app.test/diag/e/?ip=0', 'https://us.i.posthog.com/e/?ip=0'],
  ['feature flags', 'https://app.test/diag/flags/', 'https://us.i.posthog.com/flags/'],
  ['the bare prefix', 'https://app.test/diag', 'https://us.i.posthog.com/'],
  [
    'a plain HTTP dev server on a port',
    'http://localhost:3000/diag/e/',
    'https://us.i.posthog.com/e/',
  ],
  [
    'a path that looks like another host',
    'https://app.test/diag//evil.example/e/',
    'https://us.i.posthog.com//evil.example/e/',
  ],
])('forwards %s to the PostHog host for its path', async (_case, url, upstreamUrl) => {
  const fetch = answeringFetch()

  await relayToPostHog(new Request(url), {fetch})

  expect(fetch.mock.calls[0]?.[0]).toBe(upstreamUrl)
})

test('forwards the method and body with the client IP and without the site cookies', async () => {
  const fetch = echoingFetch()
  const request = new Request(CAPTURE_URL, {
    method: 'POST',
    body: '{"event":"$pageview"}',
    headers: {
      cookie: 'session=secret',
      'cf-connecting-ip': '203.0.113.7',
      'content-length': '21',
    },
  })

  const answer = await relayToPostHog(request, {fetch})

  const init = fetch.mock.calls[0]?.[1]
  const headers = new Headers(init?.headers)
  expect(init?.method).toBe('POST')
  expect(headers.get('cookie')).toBeNull()
  expect(headers.get('x-forwarded-for')).toBe('203.0.113.7')
  expect(headers.get('content-length')).toBe('21')
  expect(await answer.text()).toBe('{"event":"$pageview"}')
})

test.each([
  ['cookie', 'session=secret'],
  ['authorization', 'Bearer synthetic-token'],
  ['proxy-authorization', 'Bearer synthetic-token'],
  ['cf-access-jwt-assertion', 'synthetic.access.token'],
  ['Cf-Access-Client-Secret', 'synthetic-secret'],
])('does not forward the %s header of the visitor', async (name, value) => {
  const fetch = answeringFetch()
  const request = new Request(CAPTURE_URL, {headers: {[name]: value, accept: 'application/json'}})

  await relayToPostHog(request, {fetch})

  const headers = new Headers(fetch.mock.calls[0]?.[1]?.headers)
  expect(headers.get(name)).toBeNull()
  expect(headers.get('accept')).toBe('application/json')
})

test.each([
  ['x-forwarded-for', '198.51.100.9'],
  ['X-Forwarded-Host', 'other.example'],
  ['x-forwarded-proto', 'http'],
  ['forwarded', 'for=198.51.100.9'],
  ['x-real-ip', '198.51.100.9'],
  ['true-client-ip', '198.51.100.9'],
])('does not forward the %s header that the visitor wrote', async (name, value) => {
  const fetch = answeringFetch()
  const request = new Request(CAPTURE_URL, {headers: {[name]: value, accept: 'application/json'}})

  await relayToPostHog(request, {fetch})

  const headers = new Headers(fetch.mock.calls[0]?.[1]?.headers)
  expect(headers.get(name)).toBeNull()
  expect(headers.get('accept')).toBe('application/json')
})

test('sends only the client IP from Cloudflare as X-Forwarded-For', async () => {
  const fetch = answeringFetch()
  const request = new Request(CAPTURE_URL, {
    headers: {'x-forwarded-for': '198.51.100.9', 'cf-connecting-ip': '203.0.113.7'},
  })

  await relayToPostHog(request, {fetch})

  expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get('x-forwarded-for')).toBe('203.0.113.7')
})

// The runtime then sends PostHog the declared Content-Length, not a chunked body.
test('forwards the original body stream when the request declares its Content-Length', async () => {
  const fetch = answeringFetch()
  const request = new Request(CAPTURE_URL, {
    method: 'POST',
    body: '{}',
    headers: {'content-length': '2'},
  })

  await relayToPostHog(request, {fetch})

  expect(fetch.mock.calls[0]?.[1]?.body).toBe(request.body)
})

test('streams a body with no Content-Length through whole', async () => {
  const fetch = echoingFetch()
  const body = new TextEncoder().encode('{"event":"$pageview"}')

  const answer = await relayToPostHog(streamedRequest(CAPTURE_URL, body), {fetch})

  expect(await answer.text()).toBe('{"event":"$pageview"}')
})

test('sends no X-Forwarded-For when the request has no client IP', async () => {
  const fetch = answeringFetch()

  await relayToPostHog(new Request(CAPTURE_URL), {fetch})

  expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get('x-forwarded-for')).toBeNull()
})

test('removes set-cookie from the answer and adds the sandbox policy', async () => {
  const upstreamAnswer = new Response('{}', {
    status: 202,
    statusText: 'Accepted',
    headers: {'set-cookie': 'tracker=1', 'content-type': 'application/json'},
  })

  const answer = await relayToPostHog(new Request(CAPTURE_URL), {
    fetch: answeringFetch(upstreamAnswer),
  })

  expect(answer.status).toBe(202)
  expect(answer.statusText).toBe('Accepted')
  expect(answer.headers.get('set-cookie')).toBeNull()
  expect(answer.headers.get('content-type')).toBe('application/json')
  expect(answer.headers.get('content-security-policy')).toBe('sandbox')
  expect(await answer.text()).toBe('{}')
})

test('answers 504 with the sandbox policy when PostHog stalls for 10 seconds', async () => {
  fakeTimeouts()
  const upstream = stalledFetch()
  const answered = vi.fn<() => void>()

  const answer = relayToPostHog(new Request(CAPTURE_URL), {fetch: upstream.fetch})
  void answer.then(answered)
  await upstream.called
  await vi.advanceTimersByTimeAsync(9999)
  expect(answered).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)

  expect((await answer).status).toBe(504)
  expect((await answer).headers.get('content-security-policy')).toBe('sandbox')
})

test('does not abort the call when PostHog answers inside the 10 second limit', async () => {
  fakeTimeouts()
  const fetch = answeringFetch()

  await relayToPostHog(new Request(CAPTURE_URL), {fetch})
  await vi.advanceTimersByTimeAsync(10_000)

  expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(false)
})

test.each([
  ['with no body', new Request(CAPTURE_URL)],
  ['with a body', new Request(CAPTURE_URL, {method: 'POST', body: '{}'})],
])('throws a fetch error that is not a limit, for a request %s', async (_case, request) => {
  const error = new TypeError('network down')

  const answer = relayToPostHog(request, {fetch: () => Promise.reject(error)})

  await expect(answer).rejects.toBe(error)
})

test('streams a body at the byte limit through whole', async () => {
  const fetch = echoingFetch()
  const body = new Uint8Array(POSTHOG_BODY_BYTE_LIMIT)

  const answer = await relayToPostHog(streamedRequest(CAPTURE_URL, body), {fetch})

  expect(answer.status).toBe(200)
  expect((await answer.arrayBuffer()).byteLength).toBe(POSTHOG_BODY_BYTE_LIMIT)
})

test('answers 413 to a body one byte over the limit with no Content-Length', async () => {
  const fetch = echoingFetch()
  const body = new Uint8Array(POSTHOG_BODY_BYTE_LIMIT + 1)

  const answer = await relayToPostHog(streamedRequest(CAPTURE_URL, body), {fetch})

  expect(answer.status).toBe(413)
  expect(answer.headers.get('content-security-policy')).toBe('sandbox')
})

test('answers 413 without a call to PostHog when Content-Length is over the limit', async () => {
  const fetch = answeringFetch()
  const request = new Request(CAPTURE_URL, {
    method: 'POST',
    body: '{}',
    headers: {'content-length': `${POSTHOG_BODY_BYTE_LIMIT + 1}`},
  })

  const answer = await relayToPostHog(request, {fetch})

  expect(answer.status).toBe(413)
  expect(fetch).not.toHaveBeenCalled()
})
