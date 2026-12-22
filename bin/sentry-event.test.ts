import {expect, test} from 'bun:test'
import {type SentryEvent, type SentryFetch, sendSentryEvent} from './sentry-event'

const dsn = 'https://public-key@o1.ingest.us.sentry.io/42'
const event: SentryEvent = {
  message: 'Production smoke check failed\n/ -> HTTP 500',
  environment: 'production',
  release: 'abc123',
  fingerprint: ['production-smoke-check'],
  tags: {app: 'revision.city'},
  extra: {attempts: 24},
}

// Answers every call with `answer` and keeps each request.
const fakeFetch = (answer: () => Promise<Response>) => {
  const calls: Array<{url: string; body: string}> = []
  const fetch: SentryFetch = async (url, init) => {
    calls.push({url: url.href, body: typeof init.body === 'string' ? init.body : ''})
    return answer()
  }
  return {fetch, calls}
}

test('an event goes as one envelope to the envelope endpoint of the DSN project', async () => {
  const {fetch, calls} = fakeFetch(async () => new Response('{}'))

  const result = await sendSentryEvent({dsn, event, fetch})

  expect(calls).toHaveLength(1)
  expect(calls[0]?.url).toBe('https://o1.ingest.us.sentry.io/api/42/envelope/')
  const [header, itemHeader, payload] = (calls[0]?.body ?? '')
    .split('\n')
    .map((line) => JSON.parse(line))
  expect(header).toMatchObject({dsn})
  expect(itemHeader).toEqual({type: 'event'})
  expect(payload).toMatchObject({
    event_id: header.event_id,
    platform: 'node',
    level: 'error',
    // cSpell:words logentry -- the Sentry event field that holds a message
    logentry: {formatted: event.message},
    environment: 'production',
    release: 'abc123',
    fingerprint: ['production-smoke-check'],
    tags: {app: 'revision.city'},
    extra: {attempts: 24},
  })
  expect(result).toEqual({eventId: header.event_id})
  expect(header.event_id).toMatch(/^[0-9a-f]{32}$/)
})

test('a value that is not a Sentry DSN sends nothing', async () => {
  const {fetch, calls} = fakeFetch(async () => new Response('{}'))

  const notSentryDsnValues = [
    'not a url',
    'https://o1.ingest.us.sentry.io/42',
    'https://key@host/x/42',
    'custom://key@host/42',
  ]
  const results = await Promise.all(
    notSentryDsnValues.map((value) => sendSentryEvent({dsn: value, event, fetch})),
  )

  expect(results).toEqual(notSentryDsnValues.map(() => ({problem: 'the DSN is not a Sentry DSN'})))
  expect(calls).toHaveLength(0)
})

test('a refused event returns the status of the answer', async () => {
  const {fetch} = fakeFetch(async () => new Response(null, {status: 429}))

  expect(await sendSentryEvent({dsn, event, fetch})).toEqual({
    problem: 'Sentry answered HTTP 429',
  })
})

test('a failed request returns its error and does not throw', async () => {
  const {fetch} = fakeFetch(async () => {
    throw new Error('getaddrinfo ENOTFOUND o1.ingest.us.sentry.io')
  })

  expect(await sendSentryEvent({dsn, event, fetch})).toEqual({
    problem: 'getaddrinfo ENOTFOUND o1.ingest.us.sentry.io',
  })
})
