import type {APIRequestContext, PlaywrightWorkerArgs} from '@playwright/test'
import {expect, test} from '@playwright/test'

import {isPreviewHost} from './diffs/lib/preview-auth'

// GitHub's app-install flow lands the browser on the OAuth callback with
// ?setup_action=... and no state bound to this browser (that flow starts on
// github.com, not at /login). These prove the callback treats that landing as
// "installation finished" instead of answering 400 Invalid OAuth state.
//
// They need the worker booted with sign-in configured. Without
// GITHUB_APP_CLIENT_ID, GITHUB_APP_CLIENT_SECRET, GITHUB_TOKEN_KEYS or the DB
// binding the auth routes answer 503 and the tests skip. Locally, set the three
// values in apps/revision.city/.dev.vars and build in the `development` mode,
// which declares them. Placeholders work for the two client values, because
// nothing here exchanges a code. The deployed preview has the real secrets of
// the worker.

// The dev worker that previews ask to run sign-in, as PREVIEW_AUTH_PROXY_URL in
// cloudflare.config.ts sets it.
const DEV_WORKER_URL = 'https://revision-city-dev.nullserve.workers.dev'

const SETUP_CALLBACK_PATH =
  '/api/auth/github/callback?code=e2e-unverified&installation_id=1&setup_action=install'

// Probes with a throwaway context so its state cookie never leaks into a test.
async function isGitHubAuthConfigured(
  playwright: PlaywrightWorkerArgs['playwright'],
  baseURL: string | undefined,
): Promise<boolean> {
  const probe = await playwright.request.newContext({baseURL})
  const response = await probe.get('/api/auth/github/login', {maxRedirects: 0})
  await probe.dispose()
  return response.status() !== 503
}

interface SignInStart {
  urlWithoutQuery: string
  proxyAuthTo: string | null
}

// GitHub registers no wildcard callbacks, so a per-PR preview cannot be an OAuth
// redirect target. Its sign-in starts on the dev worker and names the preview's
// callback.
function expectedSignInStart(baseURL: string | undefined): SignInStart {
  const hostname = new URL(baseURL ?? 'http://localhost').hostname
  return isPreviewHost({hostname, proxyURL: DEV_WORKER_URL})
    ? {
        urlWithoutQuery: `${DEV_WORKER_URL}/api/auth/github/login`,
        proxyAuthTo: new URL('/api/auth/github/callback', baseURL).href,
      }
    : {urlWithoutQuery: 'https://github.com/login/oauth/authorize', proxyAuthTo: null}
}

function getSetupCallbackResponse(
  request: APIRequestContext,
  cookie?: string,
): ReturnType<APIRequestContext['get']> {
  return request.get(SETUP_CALLBACK_PATH, {
    maxRedirects: 0,
    headers: cookie === undefined ? {} : {cookie},
  })
}

test('post-install callback refuses an old session cookie, clears it, and starts a sign-in', async ({
  playwright,
  baseURL,
  request,
}) => {
  test.skip(
    !(await isGitHubAuthConfigured(playwright, baseURL)),
    'GitHub App credentials are not configured (auth routes answer 503)',
  )

  // The cookie that held the GitHub token before the sessions moved to the
  // database.
  const oldSession = encodeURIComponent(
    JSON.stringify({accessToken: 'e2e-placeholder', login: 'e2e-visitor'}),
  )
  const response = await getSetupCallbackResponse(request, `diffs-github-auth=${oldSession}`)

  expect(response.status()).toBe(302)
  expect(response.headers().location).toContain('state=')
  const setCookies = response
    .headersArray()
    .filter((header) => header.name.toLowerCase() === 'set-cookie')
    .map((header) => header.value)
  expect(setCookies).toContainEqual(expect.stringMatching(/^diffs-github-auth=;/u))
})

test('post-install callback starts a state-bound sign-in for a signed-out visitor', async ({
  playwright,
  baseURL,
  request,
}) => {
  test.skip(
    !(await isGitHubAuthConfigured(playwright, baseURL)),
    'GitHub App credentials are not configured (auth routes answer 503)',
  )

  const expected = expectedSignInStart(baseURL)

  const response = await getSetupCallbackResponse(request)

  expect(response.status()).toBe(302)
  const location = new URL(response.headers().location ?? '', baseURL)
  expect(`${location.origin}${location.pathname}`).toBe(expected.urlWithoutQuery)
  expect(location.searchParams.get('proxyAuthTo')).toBe(expected.proxyAuthTo)
  expect(location.searchParams.has('state')).toBe(true)
})
