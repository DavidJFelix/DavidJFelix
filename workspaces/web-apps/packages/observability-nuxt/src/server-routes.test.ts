import {POSTHOG_PROXY_PREFIX, SENTRY_TUNNEL_ROUTE} from '@davidjfelix/observability'
import {createApp, type EventHandler, toWebHandler} from 'h3'
import {expect, test, vi} from 'vitest'
import {postHogRelayHandler, sentryRelayHandler} from './server-routes'

const DSN = 'https://public@o42.ingest.us.sentry.io/789'

const runtimeConfig = vi.hoisted(() => ({public: {} as Record<string, unknown>}))

vi.mock('nitropack/runtime', () => ({useRuntimeConfig: () => runtimeConfig}))

function stubFetch() {
  const fetch = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(() =>
    Promise.resolve(new Response('ok')),
  )
  vi.stubGlobal('fetch', fetch)
  return fetch
}

function serve(handler: EventHandler) {
  return toWebHandler(createApp().use(handler))
}

function envelopeRequest(): Request {
  const envelope = `${JSON.stringify({dsn: DSN})}\n{"type":"event"}\n{}`
  return new Request(`https://app.test${SENTRY_TUNNEL_ROUTE}`, {method: 'POST', body: envelope})
}

test('the Sentry route relays to the project of the runtime config DSN', async () => {
  runtimeConfig.public = {sentryDsn: DSN}
  const fetch = stubFetch()

  const answer = await serve(sentryRelayHandler)(envelopeRequest())

  expect(answer.status).toBe(200)
  expect(fetch.mock.calls[0]?.[0]).toBe('https://o42.ingest.us.sentry.io/api/789/envelope/')
})

test('the Sentry route answers 404 and relays nothing when the DSN is empty', async () => {
  runtimeConfig.public = {sentryDsn: ''}
  const fetch = stubFetch()

  const answer = await serve(sentryRelayHandler)(envelopeRequest())

  expect(answer.status).toBe(404)
  expect(fetch).not.toHaveBeenCalled()
})

test('the Sentry route answers 404 when the DSN is not a string', async () => {
  runtimeConfig.public = {sentryDsn: 42}
  const fetch = stubFetch()

  const answer = await serve(sentryRelayHandler)(envelopeRequest())

  expect(answer.status).toBe(404)
  expect(fetch).not.toHaveBeenCalled()
})

test('the PostHog route relays to PostHog and sandboxes the answer', async () => {
  const fetch = stubFetch()
  const request = new Request(`https://app.test${POSTHOG_PROXY_PREFIX}/e/`, {method: 'POST'})

  const answer = await serve(postHogRelayHandler)(request)

  expect(fetch.mock.calls[0]?.[0]).toBe('https://us.i.posthog.com/e/')
  expect(answer.headers.get('content-security-policy')).toBe('sandbox')
})
