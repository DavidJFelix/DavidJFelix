import {SENTRY_TUNNEL_ROUTE} from '@davidjfelix/observability'
import {expect, test} from '@playwright/test'

// The local `astro preview` boot and the per-PR preview are built with no Sentry DSN, so the tunnel
// route forwards nothing and the suite never touches Sentry.

test('the tunnel route answers 404 to a GET in a build with no DSN', async ({request}) => {
  const response = await request.get(SENTRY_TUNNEL_ROUTE)
  expect(response.status()).toBe(404)
})

test('the tunnel route answers 404 to an envelope in a build with no DSN', async ({request}) => {
  const response = await request.post(SENTRY_TUNNEL_ROUTE, {
    headers: {'content-type': 'application/x-sentry-envelope'},
    data: `${JSON.stringify({dsn: 'https://key@o1.ingest.us.sentry.io/1'})}\n`,
  })
  expect(response.status()).toBe(404)
})
