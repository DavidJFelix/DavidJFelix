import {POSTHOG_PROXY_PREFIX, SENTRY_TUNNEL_ROUTE} from '@davidjfelix/observability'
import {expect, test, vi} from 'vitest'
import * as postHogRoute from './posthog-relay-route'
import * as sentryRoute from './sentry-relay-route'

const DSN = 'https://public@o42.ingest.us.sentry.io/789'

function stubFetch() {
  const fetch = vi.fn<typeof globalThis.fetch>(() => Promise.resolve(new Response('ok')))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

function envelopeRequest(): Request {
  const envelope = `${JSON.stringify({dsn: DSN})}\n{"type":"event"}\n{}`
  return new Request(`https://site.test${SENTRY_TUNNEL_ROUTE}`, {method: 'POST', body: envelope})
}

test('both relay routes render on demand', () => {
  expect(sentryRoute.prerender).toBe(false)
  expect(postHogRoute.prerender).toBe(false)
})

test('the Sentry route relays to the project of the inlined DSN', async () => {
  vi.stubEnv('PUBLIC_SENTRY_DSN', DSN)
  const fetch = stubFetch()

  const answer = await sentryRoute.ALL({request: envelopeRequest()})

  expect(answer.status).toBe(200)
  expect(fetch.mock.calls[0]?.[0]).toBe('https://o42.ingest.us.sentry.io/api/789/envelope/')
})

test('the Sentry route answers 404 and relays nothing when the build has no DSN', async () => {
  vi.stubEnv('PUBLIC_SENTRY_DSN', '')
  const fetch = stubFetch()

  const answer = await sentryRoute.ALL({request: envelopeRequest()})

  expect(answer.status).toBe(404)
  expect(fetch).not.toHaveBeenCalled()
})

test('the PostHog route relays to PostHog and sandboxes the answer', async () => {
  const fetch = stubFetch()
  const request = new Request(`https://site.test${POSTHOG_PROXY_PREFIX}/e/`, {method: 'POST'})

  const answer = await postHogRoute.ALL({request})

  expect(fetch.mock.calls[0]?.[0]).toBe('https://us.i.posthog.com/e/')
  expect(answer.headers.get('content-security-policy')).toBe('sandbox')
})
