import {expect, test} from '@playwright/test'

// A browser navigation sends `Sec-Fetch-Mode: navigate`. Cloudflare answers a
// navigation to a path with no asset with the SPA shell, unless
// `runWorkerFirst` in cloudflare.config.ts lists the path. These worker routes
// must answer a navigation themselves.

const NAVIGATE = {'sec-fetch-mode': 'navigate'}

test('a navigation to the OG card gets the PNG from the worker', async ({request}) => {
  const response = await request.get('/og/default.png', {headers: NAVIGATE})
  expect(response.status()).toBe(200)
  expect(response.headers()['content-type']).toContain('image/png')
})

test('a navigation to the Sentry tunnel gets the worker, not the shell', async ({request}) => {
  // The e2e build has no Sentry DSN, so the worker answers 404 with no body.
  const response = await request.get('/bugs', {headers: NAVIGATE})
  expect(response.status()).toBe(404)
  expect(await response.text()).toBe('')
})

test('a navigation to the PostHog proxy gets the worker, not the shell', async ({request}) => {
  // The upstream answer depends on the network, so the test checks only that
  // the answer is not the shell.
  const shell = await (await request.get('/', {headers: NAVIGATE})).text()
  const response = await request.get('/diag/static/array.js', {headers: NAVIGATE})
  expect(await response.text()).not.toBe(shell)
})
