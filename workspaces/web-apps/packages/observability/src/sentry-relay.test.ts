import {assert, asyncProperty, uint8Array} from 'fast-check'
import {expect, test, vi} from 'vitest'
import {
  answeringFetch,
  failingRequest,
  fakeTimeouts,
  stalledFetch,
  streamedRequest,
} from './fake-upstream'
import {SENTRY_TUNNEL_ROUTE} from './routes'
import {relayToSentry, SENTRY_ENVELOPE_BYTE_LIMIT} from './sentry-relay'

const DSN = 'https://public@o42.ingest.us.sentry.io/789'
const INGEST_URL = 'https://o42.ingest.us.sentry.io/api/789/envelope/'
const TUNNEL_URL = `https://app.test${SENTRY_TUNNEL_ROUTE}`

// The items hold bytes that are not valid UTF-8, as a binary attachment does.
const BINARY_ITEM = Uint8Array.of(0x7b, 0x7d, 0x0a, 0xff, 0xfe, 0x00, 0x80, 0xc3, 0x0a)

function envelopeOf(headerLine: string, items: Uint8Array = BINARY_ITEM): Uint8Array<ArrayBuffer> {
  const header = new TextEncoder().encode(`${headerLine}\n`)
  const envelope = new Uint8Array(header.byteLength + items.byteLength)
  envelope.set(header)
  envelope.set(items, header.byteLength)
  return envelope
}

function envelopeFor(dsn: unknown): Uint8Array<ArrayBuffer> {
  return envelopeOf(JSON.stringify({event_id: 'e1', dsn}))
}

function envelopeOfSize(byteCount: number): Uint8Array<ArrayBuffer> {
  const headerLine = JSON.stringify({dsn: DSN})
  return envelopeOf(headerLine, new Uint8Array(byteCount - headerLine.length - 1).fill(0x61))
}

function post(body: BodyInit | null): Request {
  return new Request(TUNNEL_URL, {method: 'POST', body})
}

test('forwards an envelope to the ingest endpoint of its project with the same bytes', async () => {
  const fetch = answeringFetch(new Response('{"id":"e1"}', {status: 200}))
  const envelope = envelopeFor(DSN)

  const answer = await relayToSentry(post(envelope), {dsn: DSN, fetch})

  expect(answer.status).toBe(200)
  expect(await answer.text()).toBe('{"id":"e1"}')
  const [url, init] = fetch.mock.calls[0] ?? []
  expect(url).toBe(INGEST_URL)
  expect(init?.method).toBe('POST')
  expect(new Headers(init?.headers).get('content-type')).toBe('application/x-sentry-envelope')
  expect(init?.body).toEqual(envelope)
})

test('sends only the client IP from Cloudflare as X-Forwarded-For', async () => {
  const fetch = answeringFetch()
  const request = new Request(TUNNEL_URL, {
    method: 'POST',
    body: envelopeFor(DSN),
    headers: {
      'cf-connecting-ip': '203.0.113.7',
      'x-forwarded-for': '198.51.100.9',
      cookie: 'session=secret',
    },
  })

  await relayToSentry(request, {dsn: DSN, fetch})

  const headers = new Headers(fetch.mock.calls[0]?.[1]?.headers)
  expect([...headers]).toEqual([
    ['content-type', 'application/x-sentry-envelope'],
    ['x-forwarded-for', '203.0.113.7'],
  ])
})

test('sends no X-Forwarded-For when Cloudflare gives no client IP', async () => {
  const fetch = answeringFetch()
  const request = new Request(TUNNEL_URL, {
    method: 'POST',
    body: envelopeFor(DSN),
    headers: {'x-forwarded-for': '198.51.100.9'},
  })

  await relayToSentry(request, {dsn: DSN, fetch})

  expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).has('x-forwarded-for')).toBe(false)
})

test('forwards any bytes after the header line unchanged', async () => {
  await assert(
    asyncProperty(uint8Array(), async (items) => {
      const fetch = answeringFetch()
      const envelope = envelopeOf(JSON.stringify({dsn: DSN}), items)

      await relayToSentry(streamedRequest(TUNNEL_URL, envelope), {dsn: DSN, fetch})

      expect(fetch.mock.calls[0]?.[1]?.body).toEqual(envelope)
    }),
  )
})

test('forwards an envelope that is only a header line with no newline', async () => {
  const fetch = answeringFetch()
  const envelope = JSON.stringify({dsn: DSN})

  await relayToSentry(post(envelope), {dsn: DSN, fetch})

  expect(fetch.mock.calls[0]?.[1]?.body).toEqual(new TextEncoder().encode(envelope))
})

test('forwards to an ingest host with no region', async () => {
  const fetch = answeringFetch()
  const dsn = 'https://public@o42.ingest.sentry.io/789'

  await relayToSentry(post(envelopeFor(dsn)), {dsn, fetch})

  expect(fetch.mock.calls[0]?.[0]).toBe('https://o42.ingest.sentry.io/api/789/envelope/')
})

test.each([
  ['another project', envelopeFor('https://public@o42.ingest.us.sentry.io/111'), 403],
  ['another Sentry ingest host', envelopeFor('https://public@o99.ingest.us.sentry.io/789'), 403],
  ['a host that is not Sentry', envelopeFor('https://public@evil.example/789'), 400],
  [
    'a host that goes on after sentry.io',
    envelopeFor('https://public@o42.ingest.sentry.io.evil.example/789'),
    400,
  ],
  ['plain HTTP', envelopeFor('http://public@o42.ingest.us.sentry.io/789'), 400],
  ['no public key', envelopeFor('https://o42.ingest.us.sentry.io/789'), 400],
  ['a project id that is not a number', envelopeFor('https://public@o42.ingest.sentry.io/x'), 400],
  ['a DSN that is not a URL', envelopeFor('not a url'), 400],
  ['a DSN that is not a string', envelopeFor(42), 400],
  ['a header with no DSN', envelopeOf(JSON.stringify({event_id: 'e1'})), 400],
  ['a header that is null', envelopeOf('null'), 400],
  ['a first line that is not JSON', envelopeOf('not json'), 400],
  ['an empty body', null, 400],
])('forwards nothing for an envelope with %s', async (_case, body, status) => {
  const fetch = answeringFetch()

  const answer = await relayToSentry(post(body), {dsn: DSN, fetch})

  expect(answer.status).toBe(status)
  expect(fetch).not.toHaveBeenCalled()
})

test.each([
  ['missing', undefined],
  ['empty', ''],
  ['not a URL', 'not a url'],
  ['not a Sentry ingest DSN', 'https://public@evil.example/789'],
])('answers 404 and forwards nothing when the app DSN is %s', async (_case, dsn) => {
  const fetch = answeringFetch()

  const answer = await relayToSentry(post(envelopeFor(DSN)), {dsn, fetch})

  expect(answer.status).toBe(404)
  expect(fetch).not.toHaveBeenCalled()
})

test('answers 405 with an Allow header to a method other than POST', async () => {
  const fetch = answeringFetch()

  const answer = await relayToSentry(new Request(TUNNEL_URL), {dsn: DSN, fetch})

  expect(answer.status).toBe(405)
  expect(answer.headers.get('allow')).toBe('POST')
  expect(fetch).not.toHaveBeenCalled()
})

test('forwards a streamed envelope at the byte limit', async () => {
  const fetch = answeringFetch()
  const envelope = envelopeOfSize(SENTRY_ENVELOPE_BYTE_LIMIT)

  const answer = await relayToSentry(streamedRequest(TUNNEL_URL, envelope), {dsn: DSN, fetch})

  expect(answer.status).toBe(200)
  expect(fetch.mock.calls[0]?.[1]?.body).toEqual(envelope)
})

test('answers 413 to a body one byte over the limit with no Content-Length', async () => {
  const fetch = answeringFetch()
  const envelope = envelopeOfSize(SENTRY_ENVELOPE_BYTE_LIMIT + 1)

  const answer = await relayToSentry(streamedRequest(TUNNEL_URL, envelope), {dsn: DSN, fetch})

  expect(answer.status).toBe(413)
  expect(fetch).not.toHaveBeenCalled()
})

test('answers 413 to a body over the limit that has a false Content-Length', async () => {
  const fetch = answeringFetch()
  const request = new Request(TUNNEL_URL, {
    method: 'POST',
    body: envelopeOfSize(SENTRY_ENVELOPE_BYTE_LIMIT + 1),
    headers: {'content-length': '100'},
  })

  const answer = await relayToSentry(request, {dsn: DSN, fetch})

  expect(answer.status).toBe(413)
  expect(fetch).not.toHaveBeenCalled()
})

test('answers 504 when Sentry stalls for 10 seconds', async () => {
  fakeTimeouts()
  const upstream = stalledFetch()
  const answered = vi.fn<() => void>()

  const answer = relayToSentry(post(envelopeFor(DSN)), {dsn: DSN, fetch: upstream.fetch})
  void answer.then(answered)
  await upstream.called
  await vi.advanceTimersByTimeAsync(9999)
  expect(answered).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)

  expect((await answer).status).toBe(504)
})

test('does not abort the call when Sentry answers inside the 10 second limit', async () => {
  fakeTimeouts()
  const fetch = answeringFetch()

  await relayToSentry(post(envelopeFor(DSN)), {dsn: DSN, fetch})
  await vi.advanceTimersByTimeAsync(10_000)

  expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(false)
})

test('uses the global fetch when it gets no fetch', async () => {
  const fetch = answeringFetch()
  vi.stubGlobal('fetch', fetch)

  await relayToSentry(post(envelopeFor(DSN)), {dsn: DSN})

  expect(fetch.mock.calls[0]?.[0]).toBe(INGEST_URL)
})

test('throws a fetch error that is not the time limit', async () => {
  const error = new TypeError('network down')

  const answer = relayToSentry(post(envelopeFor(DSN)), {
    dsn: DSN,
    fetch: () => Promise.reject(error),
  })

  await expect(answer).rejects.toBe(error)
})

test('throws a body error that is not the byte limit', async () => {
  const error = new TypeError('client disconnected')

  const answer = relayToSentry(failingRequest(TUNNEL_URL, error), {dsn: DSN})

  await expect(answer).rejects.toBe(error)
})
