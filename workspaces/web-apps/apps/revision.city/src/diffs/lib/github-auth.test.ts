import {expect, onTestFinished, test, vi} from 'vitest'

import {
  handleGitHubAuthConfigRequest,
  handleGitHubDisconnectRequest,
  handleGitHubLoginRequest,
  handleGitHubLogoutRequest,
  handleGitHubManageAccessRequest,
  handleGitHubOAuthCallbackRequest,
  handleGitHubSessionRequest,
  resolveGitHubAuth,
  withSetCookieHeaders,
} from './github-auth'
import {decodeProxyState, encodeProxyState} from './preview-auth'
import {createTestAccounts} from './test-sign-in'

const ORIGIN = 'https://revision.city'
const OTHER_ORIGIN = 'https://example.com'
const CREDENTIALS = {clientId: 'Iv1.test-client', clientSecret: 'shh-secret'}
// One memory store for the file. Each sign-in gets its own random session id.
const accounts = await createTestAccounts()
const readAccounts = async () => accounts
const AUTH = {credentials: CREDENTIALS, readAccounts}
const NO_ACCOUNTS = {credentials: CREDENTIALS, readAccounts: async () => undefined}

// fetch by call signature only: lib.dom types `typeof fetch` with a required
// static `preconnect`, which a plain stub cannot (and need not) satisfy.
type FetchLike = (...args: Parameters<typeof fetch>) => ReturnType<typeof fetch>

const jsonResponse = (body: unknown, status = 200): Response => Response.json(body, {status})

// Stands in for GitHub's token + user endpoints during the callback flow.
const stubGitHubFetch = (
  overrides: {token?: unknown; user?: unknown; tokenStatus?: number; userStatus?: number} = {},
) =>
  vi.fn<FetchLike>(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.startsWith('https://github.com/login/oauth/access_token')) {
      return jsonResponse(
        overrides.token ?? {access_token: 'ghu_token', token_type: 'bearer'},
        overrides.tokenStatus ?? 200,
      )
    }
    if (url.startsWith('https://api.github.com/user')) {
      return jsonResponse(
        overrides.user ?? {id: 42, login: 'test-user', avatar_url: 'https://a.test/i.png'},
        overrides.userStatus ?? 200,
      )
    }
    throw new Error(`Unexpected fetch: ${url}`)
  })

const getSetCookies = (response: Response): string[] => response.headers.getSetCookie()

const cookiePair = (setCookie: string): string => setCookie.split(';', 1)[0] ?? ''

// Empty values read as missing, so a shell that exports the app credentials does not change the result.
const withoutAppCredentials = () => {
  vi.stubEnv('GITHUB_APP_CLIENT_ID', '')
  vi.stubEnv('GITHUB_APP_CLIENT_SECRET', '')
}

// Runs login then callback and returns the session Set-Cookie so other tests
// can exercise cookie-bearing requests through the real flow.
async function signIn(
  fetchImpl = stubGitHubFetch(),
): Promise<{sessionCookie: string; callbackResponse: Response}> {
  const login = await handleGitHubLoginRequest(
    new Request(`${ORIGIN}/api/auth/github/login?returnTo=/diffs/o/r/pull/1`),
    AUTH,
  )
  const stateCookie = cookiePair(getSetCookies(login)[0] ?? '')
  const state = new URL(login.headers.get('location') ?? '').searchParams.get('state')

  const callbackResponse = await handleGitHubOAuthCallbackRequest(
    new Request(`${ORIGIN}/api/auth/github/callback?code=abc&state=${state}`, {
      headers: {cookie: stateCookie},
    }),
    {...AUTH, fetch: fetchImpl},
  )
  const sessionCookie = getSetCookies(callbackResponse)
    .map(cookiePair)
    .find((pair) => pair.startsWith('revision-city-session=') && !pair.endsWith('='))
  return {sessionCookie: sessionCookie ?? '', callbackResponse}
}

test('login redirects to GitHub authorize with client id, callback URL, and a state cookie', async () => {
  const response = await handleGitHubLoginRequest(
    new Request(`${ORIGIN}/api/auth/github/login?returnTo=/diffs/o/r/pull/1`),
    AUTH,
  )

  expect(response.status).toBe(302)
  const location = new URL(response.headers.get('location') ?? '')
  expect(location.origin + location.pathname).toBe('https://github.com/login/oauth/authorize')
  expect(location.searchParams.get('client_id')).toBe(CREDENTIALS.clientId)
  expect(location.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/api/auth/github/callback`)
  expect(location.searchParams.get('state')).toBeTruthy()

  const [stateCookie] = getSetCookies(response)
  expect(stateCookie).toContain('diffs-github-oauth-state=')
  expect(stateCookie).toContain('HttpOnly')
  expect(stateCookie).toContain('SameSite=Lax')
  expect(stateCookie).toContain('Secure')
  expect(stateCookie).toContain('Path=/')
})

test('login omits Secure on plain-HTTP local dev', async () => {
  const response = await handleGitHubLoginRequest(
    new Request('http://localhost:3005/api/auth/github/login'),
    AUTH,
  )
  expect(getSetCookies(response)[0]).not.toContain('Secure')
})

test('login returns 503 when the app credentials are not configured', async () => {
  withoutAppCredentials()
  const response = await handleGitHubLoginRequest(new Request(`${ORIGIN}/api/auth/github/login`))
  expect(response.status).toBe(503)
})

test('login returns 503 without the account database or keys', async () => {
  const response = await handleGitHubLoginRequest(
    new Request(`${ORIGIN}/api/auth/github/login`),
    NO_ACCOUNTS,
  )

  expect(response.status).toBe(503)
  expect(getSetCookies(response)).toEqual([])
})

test('login reads the app credentials from the environment', async () => {
  vi.stubEnv('GITHUB_APP_CLIENT_ID', CREDENTIALS.clientId)
  vi.stubEnv('GITHUB_APP_CLIENT_SECRET', CREDENTIALS.clientSecret)
  const response = await handleGitHubLoginRequest(new Request(`${ORIGIN}/api/auth/github/login`), {
    readAccounts,
  })

  expect(response.status).toBe(302)
  const location = new URL(response.headers.get('location') ?? '')
  expect(location.searchParams.get('client_id')).toBe(CREDENTIALS.clientId)
})

test('callback returns 503 when the app credentials are not configured', async () => {
  withoutAppCredentials()
  const fetchImpl = stubGitHubFetch()
  const response = await handleGitHubOAuthCallbackRequest(
    new Request(`${ORIGIN}/api/auth/github/callback?code=abc&state=any`),
    {fetch: fetchImpl},
  )

  expect(response.status).toBe(503)
  expect(fetchImpl).not.toHaveBeenCalled()
})

test('callback returns 503 without the account database or keys, before it exchanges the code', async () => {
  const login = await handleGitHubLoginRequest(new Request(`${ORIGIN}/api/auth/github/login`), AUTH)
  const stateCookie = cookiePair(getSetCookies(login)[0] ?? '')
  const state = new URL(login.headers.get('location') ?? '').searchParams.get('state')
  const fetchImpl = stubGitHubFetch()

  const response = await handleGitHubOAuthCallbackRequest(
    new Request(`${ORIGIN}/api/auth/github/callback?code=abc&state=${state}`, {
      headers: {cookie: stateCookie},
    }),
    {...NO_ACCOUNTS, fetch: fetchImpl},
  )

  expect(response.status).toBe(503)
  expect(fetchImpl).not.toHaveBeenCalled()
  expect(getSetCookies(response)).toEqual([expect.stringMatching(/^diffs-github-oauth-state=;/u)])
})

test('callback exchanges the code, starts a session, and returns to the diff', async () => {
  const fetchImpl = stubGitHubFetch()
  const {sessionCookie, callbackResponse} = await signIn(fetchImpl)

  expect(callbackResponse.status).toBe(302)
  expect(callbackResponse.headers.get('location')).toBe('/diffs/o/r/pull/1')
  expect(sessionCookie).toMatch(/^revision-city-session=[\w-]{43}$/u)
  expect(getSetCookies(callbackResponse)).toEqual(
    expect.arrayContaining([
      'diffs-github-auth=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax; Secure',
      `${sessionCookie}; Max-Age=15552000; Path=/; HttpOnly; SameSite=Lax; Secure`,
    ]),
  )
  const auth = await resolveGitHubAuth(
    new Request(`${ORIGIN}/api/diffs/diff`, {headers: {cookie: sessionCookie}}),
    AUTH,
  )
  expect(auth.session).toEqual({
    accessToken: 'ghu_token',
    login: 'test-user',
    avatarUrl: 'https://a.test/i.png',
  })
  // The state cookie is cleared alongside setting the session.
  expect(
    getSetCookies(callbackResponse).some((cookie) =>
      cookie.startsWith('diffs-github-oauth-state=;'),
    ),
  ).toBe(true)

  const exchangeCall = fetchImpl.mock.calls[0]

  expect(exchangeCall?.[0]).toBe('https://github.com/login/oauth/access_token')
  const body = exchangeCall?.[1]?.body as URLSearchParams
  expect(body.get('client_id')).toBe(CREDENTIALS.clientId)
  expect(body.get('client_secret')).toBe(CREDENTIALS.clientSecret)
  expect(body.get('code')).toBe('abc')
})

test('callback rejects a state mismatch without setting a session', async () => {
  const login = await handleGitHubLoginRequest(new Request(`${ORIGIN}/api/auth/github/login`), {
    ...AUTH,
  })
  const stateCookie = cookiePair(getSetCookies(login)[0] ?? '')

  const response = await handleGitHubOAuthCallbackRequest(
    new Request(`${ORIGIN}/api/auth/github/callback?code=abc&state=forged`, {
      headers: {cookie: stateCookie},
    }),
    {...AUTH, fetch: stubGitHubFetch()},
  )

  expect(response.status).toBe(400)
  expect(getSetCookies(response).some((c) => c.startsWith('revision-city-session='))).toBe(false)
})

test('post-install callback redirects a signed-in visitor back without exchanging the code', async () => {
  const {sessionCookie} = await signIn()
  const setupFetch = stubGitHubFetch()

  const response = await handleGitHubOAuthCallbackRequest(
    new Request(
      `${ORIGIN}/api/auth/github/callback?code=unverified&installation_id=149599025&setup_action=install`,
      {headers: {cookie: sessionCookie}},
    ),
    {...AUTH, fetch: setupFetch},
  )

  expect(response.status).toBe(302)
  expect(response.headers.get('location')).toBe('/diffs')
  // The code arrived without a state bound to this browser, so it is never
  // sent to GitHub's token endpoint.
  expect(setupFetch).not.toHaveBeenCalled()
})

test('post-install callback keeps the return path from a pending state cookie', async () => {
  const login = await handleGitHubLoginRequest(
    new Request(`${ORIGIN}/api/auth/github/login?returnTo=/diffs/o/r/pull/1`),
    AUTH,
  )
  const stateCookie = cookiePair(getSetCookies(login)[0] ?? '')
  const {sessionCookie} = await signIn()

  const response = await handleGitHubOAuthCallbackRequest(
    new Request(`${ORIGIN}/api/auth/github/callback?code=unverified&setup_action=update`, {
      headers: {cookie: `${sessionCookie}; ${stateCookie}`},
    }),
    {...AUTH, fetch: stubGitHubFetch()},
  )

  expect(response.status).toBe(302)
  expect(response.headers.get('location')).toBe('/diffs/o/r/pull/1')
})

test('post-install callback starts a state-bound sign-in for a signed-out visitor', async () => {
  const response = await handleGitHubOAuthCallbackRequest(
    new Request(
      `${ORIGIN}/api/auth/github/callback?code=unverified&installation_id=149599025&setup_action=install`,
    ),
    {...AUTH, fetch: stubGitHubFetch()},
  )

  expect(response.status).toBe(302)
  const location = new URL(response.headers.get('location') ?? '')
  expect(location.origin + location.pathname).toBe('https://github.com/login/oauth/authorize')
  expect(location.searchParams.get('state')).toBeTruthy()
  // The fresh state cookie survives: nothing appended after it clears it.
  const stateCookies = getSetCookies(response).filter((cookie) =>
    cookie.startsWith('diffs-github-oauth-state='),
  )
  expect(stateCookies).toHaveLength(1)
  expect(stateCookies[0]).not.toContain('diffs-github-oauth-state=;')
})

test('callback with a GitHub error param returns to the diff signed out', async () => {
  const response = await handleGitHubOAuthCallbackRequest(
    new Request(`${ORIGIN}/api/auth/github/callback?error=access_denied`),
    {...AUTH, fetch: stubGitHubFetch()},
  )
  expect(response.status).toBe(302)
  expect(response.headers.get('location')).toBe('/diffs')
  expect(getSetCookies(response).some((c) => c.startsWith('revision-city-session='))).toBe(false)
})

test('callback surfaces a token-exchange error response as a 502 and logs its cause', async () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

  const {callbackResponse} = await signIn(
    stubGitHubFetch({
      token: {
        error: 'bad_verification_code',
        error_description: 'The code passed is incorrect or expired.',
      },
    }),
  )

  expect(callbackResponse.status).toBe(502)
  expect(consoleError).toHaveBeenCalledExactlyOnceWith({
    event: 'github auth failure',
    step: 'code exchange',
    status: 200,
    outcome: 'refused',
    error: 'bad_verification_code',
    errorDescription: 'The code passed is incorrect or expired.',
    headers: {'content-type': 'application/json'},
  })
  consoleError.mockRestore()
})

test('callback logs the error body of a failed code exchange status', async () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

  const {callbackResponse} = await signIn(
    stubGitHubFetch({token: {error: 'unverified_user_email'}, tokenStatus: 400}),
  )

  expect(callbackResponse.status).toBe(502)
  expect(consoleError).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({step: 'code exchange', status: 400, error: 'unverified_user_email'}),
  )
  consoleError.mockRestore()
})

test('callback retries a throttled code exchange and signs in', async () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
  const stub = stubGitHubFetch()
  stub.mockImplementationOnce(async () =>
    Response.json({}, {status: 429, headers: {'Retry-After': '300'}}),
  )

  const {sessionCookie} = await signIn(stub)

  expect(sessionCookie).not.toBe('')
  expect(consoleError).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({step: 'code exchange', status: 429, retryAfter: '300'}),
  )
  consoleError.mockRestore()
})

test('callback logs the headers and the start of a block page that refuses the exchange', async () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
  const blockPage = `<html><title>Access to this site has been restricted</title>${'x'.repeat(600)}</html>`
  const stub = stubGitHubFetch()
  stub.mockImplementation(
    async () =>
      new Response(blockPage, {
        status: 429,
        headers: {'Content-Type': 'text/html', 'Retry-After': '300', 'Set-Cookie': 'session=1'},
      }),
  )

  await signIn(stub)

  const failure = consoleError.mock.calls[0]?.[0]
  expect(failure).toMatchObject({
    step: 'code exchange',
    status: 429,
    headers: {'content-type': 'text/html', 'retry-after': '300'},
    bodyStart: blockPage.slice(0, 500),
  })
  expect(failure).not.toHaveProperty('headers.set-cookie')
  consoleError.mockRestore()
})

test('callback never logs a JSON body that the exchange refuses', async () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

  await signIn(stubGitHubFetch({tokenStatus: 500, token: {access_token: 'ghu_token'}}))

  expect(consoleError).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({status: 500, bodyStart: undefined}),
  )
  consoleError.mockRestore()
})

test('callback names the GitHub rate limit when every exchange attempt is throttled', async () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
  const stub = stubGitHubFetch({tokenStatus: 429, token: {}})

  const {callbackResponse} = await signIn(stub)

  expect(callbackResponse.status).toBe(503)
  expect(await callbackResponse.text()).toContain('GitHub is limiting sign-in requests')
  expect(stub).toHaveBeenCalledTimes(3)
  consoleError.mockRestore()
})

test('callback logs the status and message when the user lookup fails', async () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
  const {callbackResponse} = await signIn(
    stubGitHubFetch({user: {message: 'Bad credentials'}, userStatus: 401}),
  )

  expect(callbackResponse.status).toBe(502)
  expect(consoleError).toHaveBeenCalledExactlyOnceWith({
    event: 'github auth failure',
    step: 'user lookup',
    status: 401,
    error: 'Bad credentials',
  })
  consoleError.mockRestore()
})

test('callback refuses a user lookup without a GitHub user id', async () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
  const {callbackResponse} = await signIn(stubGitHubFetch({user: {login: 'test-user'}}))

  expect(callbackResponse.status).toBe(502)
  expect(consoleError).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({step: 'user lookup', error: 'no login'}),
  )
  consoleError.mockRestore()
})

test('callback keeps an empty avatar when GitHub sends none', async () => {
  const {sessionCookie} = await signIn(stubGitHubFetch({user: {id: 42, login: 'test-user'}}))

  const auth = await resolveGitHubAuth(
    new Request(`${ORIGIN}/api/diffs/diff`, {headers: {cookie: sessionCookie}}),
    AUTH,
  )
  expect(auth.session?.avatarUrl).toBe('')
})

// Answers the code exchange, then gives the user lookup the response that `user` makes.
const stubUserLookup = (user: () => Promise<Response>) =>
  vi.fn<FetchLike>(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    return url.startsWith('https://api.github.com/user')
      ? user()
      : jsonResponse({access_token: 'ghu_token', token_type: 'bearer'})
  })

test('callback logs no login when the user lookup answers with a body that is not JSON', async () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
  const {callbackResponse} = await signIn(
    stubUserLookup(async () => new Response('<html>down</html>', {status: 503})),
  )

  expect(callbackResponse.status).toBe(502)
  expect(consoleError).toHaveBeenCalledExactlyOnceWith({
    event: 'github auth failure',
    step: 'user lookup',
    status: 503,
    error: 'no login',
  })
  consoleError.mockRestore()
})

test('callback logs the cause when the user lookup request throws', async () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
  const {callbackResponse} = await signIn(
    stubUserLookup(async () => {
      throw new TypeError('fetch failed')
    }),
  )

  expect(callbackResponse.status).toBe(502)
  expect(consoleError).toHaveBeenCalledExactlyOnceWith({
    event: 'github auth failure',
    step: 'user lookup',
    error: 'TypeError: fetch failed',
  })
  consoleError.mockRestore()
})

test('callback answers 502 and logs the cause when the code exchange request throws', async () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
  const {callbackResponse} = await signIn(
    vi.fn<FetchLike>(async () => {
      throw new TypeError('fetch failed')
    }),
  )

  expect(callbackResponse.status).toBe(502)
  expect(consoleError).toHaveBeenCalledExactlyOnceWith({
    event: 'github auth failure',
    step: 'code exchange',
    outcome: 'unavailable',
    error: 'TypeError: fetch failed',
  })
  consoleError.mockRestore()
})

test('the state cookie shows neither the state nor the return path', async () => {
  const login = await handleGitHubLoginRequest(
    new Request(`${ORIGIN}/api/auth/github/login?returnTo=/diffs/o/r/pull/1`),
    AUTH,
  )
  const state = new URL(login.headers.get('location') ?? '').searchParams.get('state') ?? ''

  const stateCookie = cookiePair(getSetCookies(login)[0] ?? '')

  expect(state).not.toBe('')
  expect(stateCookie).not.toContain(state)
  expect(stateCookie).not.toContain('pull')
})

test('callback refuses a plain state cookie, even when it names the state of the request', async () => {
  const fetchImpl = stubGitHubFetch()
  const plainState = encodeURIComponent(JSON.stringify({state: 'forged', returnPath: '/diffs'}))

  const response = await handleGitHubOAuthCallbackRequest(
    new Request(`${ORIGIN}/api/auth/github/callback?code=abc&state=forged`, {
      headers: {cookie: `diffs-github-oauth-state=${plainState}`},
    }),
    {...AUTH, fetch: fetchImpl},
  )

  expect(response.status).toBe(400)
  expect(fetchImpl).not.toHaveBeenCalled()
})

test('callback refuses a state cookie that another host sealed', async () => {
  const login = await handleGitHubLoginRequest(
    new Request('https://pr-7.revision.city/api/auth/github/login'),
    AUTH,
  )
  const stateCookie = cookiePair(getSetCookies(login)[0] ?? '')
  const state = new URL(login.headers.get('location') ?? '').searchParams.get('state')
  const fetchImpl = stubGitHubFetch()

  const response = await handleGitHubOAuthCallbackRequest(
    new Request(`${ORIGIN}/api/auth/github/callback?code=abc&state=${state}`, {
      headers: {cookie: stateCookie},
    }),
    {...AUTH, fetch: fetchImpl},
  )

  expect(response.status).toBe(400)
  expect(fetchImpl).not.toHaveBeenCalled()
})

test.each([
  {elapsed: 'one millisecond under ten minutes', elapsedMs: 10 * 60 * 1000 - 1, status: 302},
  {elapsed: 'ten minutes', elapsedMs: 10 * 60 * 1000, status: 400},
])('callback after $elapsed answers $status', async ({elapsedMs, status}) => {
  vi.useFakeTimers({toFake: ['Date']})
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const login = await handleGitHubLoginRequest(new Request(`${ORIGIN}/api/auth/github/login`), AUTH)
  const stateCookie = cookiePair(getSetCookies(login)[0] ?? '')
  const state = new URL(login.headers.get('location') ?? '').searchParams.get('state')
  vi.setSystemTime(Date.now() + elapsedMs)

  const response = await handleGitHubOAuthCallbackRequest(
    new Request(`${ORIGIN}/api/auth/github/callback?code=abc&state=${state}`, {
      headers: {cookie: stateCookie},
    }),
    {...AUTH, fetch: stubGitHubFetch()},
  )

  expect(response.status).toBe(status)
})

test('session reports the signed-in login without exposing the token', async () => {
  const {sessionCookie} = await signIn()
  const response = await handleGitHubSessionRequest(
    new Request(`${ORIGIN}/api/auth/github/session`, {headers: {cookie: sessionCookie}}),
    {...AUTH, fetch: stubGitHubFetch()},
  )

  const data = await response.json<Record<string, unknown>>()
  expect(data).toEqual({
    authenticated: true,
    login: 'test-user',
    avatarUrl: 'https://a.test/i.png',
  })
  expect(JSON.stringify(data)).not.toContain('ghu_token')
})

test('session reports anonymous without a cookie', async () => {
  const response = await handleGitHubSessionRequest(
    new Request(`${ORIGIN}/api/auth/github/session`),
    {...AUTH, fetch: stubGitHubFetch()},
  )
  expect(await response.json()).toEqual({authenticated: false})
})

test('logout clears the session cookie and the old cookie, and returns to the diff', async () => {
  const response = await handleGitHubLogoutRequest(
    new Request(`${ORIGIN}/api/auth/github/logout?returnTo=/diffs/o/r/pull/1`),
  )
  expect(response.status).toBe(302)
  expect(response.headers.get('location')).toBe('/diffs/o/r/pull/1')
  expect(getSetCookies(response)).toEqual([
    'revision-city-session=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax; Secure',
    'diffs-github-auth=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax; Secure',
  ])
})

const logoutRequest = (sessionCookie: string): Request =>
  new Request(`${ORIGIN}/api/auth/github/logout?returnTo=/diffs/o/r/pull/1`, {
    headers: {cookie: sessionCookie},
  })

const expectClearedSessionCookie = (response: Response) => {
  expect(response.headers.get('location')).toBe('/diffs/o/r/pull/1')
  expect(getSetCookies(response)[0]).toContain('revision-city-session=;')
}

const resolveSession = async (sessionCookie: string) =>
  (
    await resolveGitHubAuth(
      new Request(`${ORIGIN}/api/diffs/diff`, {headers: {cookie: sessionCookie}}),
      AUTH,
    )
  ).session

test('logout ends the session of this browser and keeps the other session of the user, with no GitHub call', async () => {
  const {sessionCookie: ended} = await signIn()
  const {sessionCookie: kept} = await signIn()
  const fetchImpl = vi.fn<FetchLike>()

  const response = await handleGitHubLogoutRequest(logoutRequest(ended), {
    ...AUTH,
    fetch: fetchImpl,
  })

  expectClearedSessionCookie(response)
  expect(await resolveSession(ended)).toBeUndefined()
  expect(await resolveSession(kept)).toBeDefined()
  expect(fetchImpl).not.toHaveBeenCalled()
})

test('logout without the account database or keys still clears the cookie', async () => {
  const {sessionCookie} = await signIn()

  const response = await handleGitHubLogoutRequest(logoutRequest(sessionCookie), NO_ACCOUNTS)

  expectClearedSessionCookie(response)
  expect(await resolveSession(sessionCookie)).toBeDefined()
})

test('logout refuses a request from another site and keeps the session', async () => {
  const {sessionCookie} = await signIn()
  const request = new Request(`${ORIGIN}/api/auth/github/logout`, {
    method: 'POST',
    headers: {cookie: sessionCookie, origin: OTHER_ORIGIN},
  })

  const response = await handleGitHubLogoutRequest(request, AUTH)

  expect(response.status).toBe(403)
  expect(getSetCookies(response)).toEqual([])
  expect(await resolveSession(sessionCookie)).toBeDefined()
})

test('logout accepts a request from this site', async () => {
  const request = new Request(`${ORIGIN}/api/auth/github/logout?returnTo=/diffs/o/r/pull/1`, {
    method: 'POST',
    headers: {origin: ORIGIN},
  })

  const response = await handleGitHubLogoutRequest(request, AUTH)

  expect(response.status).toBe(302)
  expectClearedSessionCookie(response)
})

test('logout without a session reads no accounts', async () => {
  const readAccountsSpy = vi.fn<typeof readAccounts>(readAccounts)

  const response = await handleGitHubLogoutRequest(logoutRequest(''), {
    readAccounts: readAccountsSpy,
  })

  expect(readAccountsSpy).not.toHaveBeenCalled()
  expectClearedSessionCookie(response)
})

const disconnectRequest = (sessionCookie: string): Request =>
  new Request(`${ORIGIN}/api/auth/github/disconnect?returnTo=/diffs/o/r/pull/1`, {
    headers: {cookie: sessionCookie},
  })

// Disconnect ends every session of a user, so these tests sign in users of their own.
const signInAs = async (githubUserId: number) =>
  (
    await signIn(
      stubGitHubFetch({user: {id: githubUserId, login: `user-${githubUserId}`, avatar_url: ''}}),
    )
  ).sessionCookie

test('disconnect revokes the token at GitHub and ends every session of the user, but not of others', async () => {
  const [firstSession, secondSession, otherUserSession] = [
    await signInAs(7),
    await signInAs(7),
    await signInAs(8),
  ]
  const fetchImpl = vi.fn<FetchLike>(async () => new Response(null, {status: 204}))

  const response = await handleGitHubDisconnectRequest(disconnectRequest(firstSession), {
    ...AUTH,
    fetch: fetchImpl,
  })

  expect(response.status).toBe(302)
  expect(getSetCookies(response)).toEqual([
    'revision-city-session=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax; Secure',
    'diffs-github-auth=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax; Secure',
  ])
  expect(response.headers.get('location')).toBe('/diffs/o/r/pull/1')
  expect(fetchImpl).toHaveBeenCalledOnce()
  const [url, init] = fetchImpl.mock.calls[0] ?? []
  expect(url).toBe(`https://api.github.com/applications/${CREDENTIALS.clientId}/token`)
  expect(init?.method).toBe('DELETE')
  expect(new Headers(init?.headers).get('authorization')).toBe(
    `Basic ${btoa(`${CREDENTIALS.clientId}:${CREDENTIALS.clientSecret}`)}`,
  )
  expect(init?.body).toBe(JSON.stringify({access_token: 'ghu_token'}))
  expect(init?.signal).toBeInstanceOf(AbortSignal)
  expect(await resolveSession(firstSession)).toBeUndefined()
  expect(await resolveSession(secondSession)).toBeUndefined()
  expect(await resolveSession(otherUserSession)).toBeDefined()
})

test.each([
  {
    failure: 'GitHub refuses the revoke',
    fetch: async () => jsonResponse({message: 'Validation Failed'}, 422),
    logged: {status: 422, error: 'Validation Failed'},
  },
  {
    failure: 'the revoke request throws',
    fetch: async () => {
      throw new TypeError('network down')
    },
    logged: {error: 'TypeError: network down'},
  },
])('disconnect logs the cause and still ends the sessions when $failure', async (row) => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
  const sessionCookie = await signInAs(9)

  const response = await handleGitHubDisconnectRequest(disconnectRequest(sessionCookie), {
    ...AUTH,
    fetch: row.fetch,
  })

  expectClearedSessionCookie(response)
  expect(await resolveSession(sessionCookie)).toBeUndefined()
  expect(consoleError).toHaveBeenCalledExactlyOnceWith({
    event: 'github auth failure',
    step: 'token revoke',
    ...row.logged,
  })
  consoleError.mockRestore()
})

test('disconnect without the app credentials ends the sessions with no GitHub call', async () => {
  withoutAppCredentials()
  const sessionCookie = await signInAs(10)
  const fetchImpl = vi.fn<FetchLike>()

  const response = await handleGitHubDisconnectRequest(disconnectRequest(sessionCookie), {
    readAccounts,
    fetch: fetchImpl,
  })

  expectClearedSessionCookie(response)
  expect(await resolveSession(sessionCookie)).toBeUndefined()
  expect(fetchImpl).not.toHaveBeenCalled()
})

test('disconnect refuses a request from another site and keeps the session', async () => {
  const sessionCookie = await signInAs(11)
  const fetchImpl = vi.fn<FetchLike>()
  const request = new Request(`${ORIGIN}/api/auth/github/disconnect`, {
    method: 'POST',
    headers: {cookie: sessionCookie, origin: OTHER_ORIGIN},
  })

  const response = await handleGitHubDisconnectRequest(request, {...AUTH, fetch: fetchImpl})

  expect(response.status).toBe(403)
  expect(getSetCookies(response)).toEqual([])
  expect(await resolveSession(sessionCookie)).toBeDefined()
  expect(fetchImpl).not.toHaveBeenCalled()
})

test.each([
  {visitor: 'with no session', cookie: '', options: AUTH},
  {
    visitor: 'with an unknown session',
    cookie: `revision-city-session=${'a'.repeat(43)}`,
    options: AUTH,
  },
  {visitor: 'without the account database or keys', cookie: '', options: NO_ACCOUNTS},
])('disconnect $visitor clears the cookies and calls no GitHub', async (row) => {
  const fetchImpl = vi.fn<FetchLike>()

  const response = await handleGitHubDisconnectRequest(disconnectRequest(row.cookie), {
    ...row.options,
    fetch: fetchImpl,
  })

  expectClearedSessionCookie(response)
  expect(fetchImpl).not.toHaveBeenCalled()
})

test('resolveGitHubAuth returns the access token of a valid session and sets no cookie', async () => {
  const {sessionCookie} = await signIn()
  const auth = await resolveGitHubAuth(
    new Request(`${ORIGIN}/api/diffs/diff`, {headers: {cookie: sessionCookie}}),
    AUTH,
  )
  expect(auth.session?.accessToken).toBe('ghu_token')
  expect(auth.setCookieHeaders).toEqual([])
})

const OLD_COOKIE = `diffs-github-auth=${encodeURIComponent(
  JSON.stringify({accessToken: 'ghu_old', login: 'test-user'}),
)}`
const CLEARED_OLD_COOKIE = 'diffs-github-auth=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax; Secure'
const CLEARED_SESSION_COOKIE =
  'revision-city-session=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax; Secure'

test('resolveGitHubAuth refuses and clears the old cookie that held the token, with no account read', async () => {
  const readAccountsSpy = vi.fn<typeof readAccounts>(readAccounts)

  const auth = await resolveGitHubAuth(
    new Request(`${ORIGIN}/api/diffs/diff`, {headers: {cookie: OLD_COOKIE}}),
    {readAccounts: readAccountsSpy},
  )

  expect(auth).toEqual({session: undefined, setCookieHeaders: [CLEARED_OLD_COOKIE]})
  expect(readAccountsSpy).not.toHaveBeenCalled()
})

test('resolveGitHubAuth clears the old cookie next to a valid session', async () => {
  const {sessionCookie} = await signIn()

  const auth = await resolveGitHubAuth(
    new Request(`${ORIGIN}/api/diffs/diff`, {headers: {cookie: `${OLD_COOKIE}; ${sessionCookie}`}}),
    AUTH,
  )

  expect(auth.session?.accessToken).toBe('ghu_token')
  expect(auth.setCookieHeaders).toEqual([CLEARED_OLD_COOKIE])
})

test('resolveGitHubAuth clears a malformed session cookie with no account read', async () => {
  const readAccountsSpy = vi.fn<typeof readAccounts>(readAccounts)

  const auth = await resolveGitHubAuth(
    new Request(`${ORIGIN}/api/diffs/diff`, {headers: {cookie: 'revision-city-session=not-an-id'}}),
    {readAccounts: readAccountsSpy},
  )

  expect(auth).toEqual({session: undefined, setCookieHeaders: [CLEARED_SESSION_COOKIE]})
  expect(readAccountsSpy).not.toHaveBeenCalled()
})

test('resolveGitHubAuth clears the cookie of an ended session', async () => {
  const {sessionCookie} = await signIn()
  await handleGitHubLogoutRequest(logoutRequest(sessionCookie), AUTH)

  const auth = await resolveGitHubAuth(
    new Request(`${ORIGIN}/api/diffs/diff`, {headers: {cookie: sessionCookie}}),
    AUTH,
  )

  expect(auth).toEqual({session: undefined, setCookieHeaders: [CLEARED_SESSION_COOKIE]})
})

test('resolveGitHubAuth reads a session of another host as signed out', async () => {
  const {sessionCookie} = await signIn()

  const auth = await resolveGitHubAuth(
    new Request(`${OTHER_ORIGIN}/api/diffs/diff`, {headers: {cookie: sessionCookie}}),
    AUTH,
  )

  expect(auth.session).toBeUndefined()
})

test('resolveGitHubAuth keeps the session cookie but signs out without the account database or keys', async () => {
  const {sessionCookie} = await signIn()

  const auth = await resolveGitHubAuth(
    new Request(`${ORIGIN}/api/diffs/diff`, {headers: {cookie: sessionCookie}}),
    NO_ACCOUNTS,
  )

  expect(auth).toEqual({session: undefined, setCookieHeaders: []})
})

const logoutWithReturnTo = (returnTo: string): Promise<Response> =>
  handleGitHubLogoutRequest(
    new Request(`${ORIGIN}/api/auth/github/logout?returnTo=${encodeURIComponent(returnTo)}`),
  )

test('unsafe returnTo values fall back to /diffs', async () => {
  const unsafe = [
    'https://evil.test/x',
    '//evil.test/x',
    'diffs',
    '/\\evil.test/x',
    '/\t/evil.test/x',
    '/\n/evil.test/x',
    '/\r/evil.test/x',
    '//[',
    '/.//evil.test/x',
    '/..//evil.test/x',
  ]
  const responses = await Promise.all(unsafe.map((returnTo) => logoutWithReturnTo(returnTo)))
  expect(responses.map((response) => response.headers.get('location'))).toEqual(
    unsafe.map(() => '/diffs'),
  )
})

test('safe returnTo values redirect to their normalized same-site path', async () => {
  const cases = [
    ['/diffs/o/r/pull/1?tab=files#top', '/diffs/o/r/pull/1?tab=files#top'],
    ['/a\\b', '/a/b'],
    ['/a/../b', '/b'],
    ['/a\tb', '/ab'],
  ]
  const responses = await Promise.all(cases.map(([returnTo]) => logoutWithReturnTo(returnTo)))
  expect(responses.map((response) => response.headers.get('location'))).toEqual(
    cases.map(([, location]) => location),
  )
})

test('manage-access redirects a signed-in visitor to their installation on GitHub', async () => {
  const {sessionCookie} = await signIn()
  const response = await handleGitHubManageAccessRequest(
    new Request(`${ORIGIN}/api/auth/github/installations`, {headers: {cookie: sessionCookie}}),
    {
      ...AUTH,
      fetch: vi.fn<FetchLike>(async () =>
        jsonResponse({
          installations: [
            {
              id: 7,
              html_url: 'https://github.com/settings/installations/7',
              account: {login: 'test-user'},
            },
          ],
        }),
      ),
    },
  )

  expect(response.status).toBe(302)
  expect(response.headers.get('location')).toBe('https://github.com/settings/installations/7')
})

test('manage-access starts the sign-in when there is no session to manage', async () => {
  const response = await handleGitHubManageAccessRequest(
    new Request(`${ORIGIN}/api/auth/github/installations?returnTo=/diffs/o/r/pull/1`),
    AUTH,
  )

  expect(response.status).toBe(302)
  expect(response.headers.get('location')).toContain('https://github.com/login/oauth/authorize')
})

test('withSetCookieHeaders appends every cookie to the response', async () => {
  const response = withSetCookieHeaders(new Response('ok'), ['a=1; Path=/', 'b=2; Path=/'])
  expect(getSetCookies(response)).toEqual(['a=1; Path=/', 'b=2; Path=/'])
})

test('config reports the callback URL this origin will ask GitHub for', async () => {
  const response = await handleGitHubAuthConfigRequest(
    new Request('https://pr-409-revision-city.nullserve.workers.dev/api/auth/github/config'),
    AUTH,
  )

  expect(response.status).toBe(200)
  return expect(response.json()).resolves.toEqual({
    configured: true,
    callbackURL: 'https://pr-409-revision-city.nullserve.workers.dev/api/auth/github/callback',
  })
})

test('config reports not configured without the account database or keys', async () => {
  const response = await handleGitHubAuthConfigRequest(
    new Request(`${ORIGIN}/api/auth/github/config`),
    NO_ACCOUNTS,
  )

  await expect(response.json()).resolves.toMatchObject({configured: false})
})

test('config reports missing credentials without inventing a failure', async () => {
  withoutAppCredentials()
  const response = await handleGitHubAuthConfigRequest(
    new Request(`${ORIGIN}/api/auth/github/config`),
  )

  await expect(response.json()).resolves.toMatchObject({configured: false})
})

test('config never returns a credential value', async () => {
  const response = await handleGitHubAuthConfigRequest(
    new Request(`${ORIGIN}/api/auth/github/config`),
    {
      ...AUTH,
    },
  )

  expect(await response.text()).not.toContain(CREDENTIALS.clientSecret)
})

const DEV_WORKER = 'https://revision-city-dev.nullserve.workers.dev'
const PREVIEW = 'https://pr-40-revision-city-dev.nullserve.workers.dev'
const PREVIEW_CALLBACK = `${PREVIEW}/api/auth/github/callback`
const PROXY_CONFIG = {proxyURL: DEV_WORKER}

test('a preview asks the dev worker to run the dance, naming its own callback', async () => {
  const response = await handleGitHubLoginRequest(
    new Request(`${PREVIEW}/api/auth/github/login?returnTo=/diffs/o/r/pull/1`),
    {...AUTH, previewConfig: PROXY_CONFIG},
  )

  const location = new URL(response.headers.get('location') ?? '')
  expect(location.origin).toBe(DEV_WORKER)
  expect(location.pathname).toBe('/api/auth/github/login')
  expect(location.searchParams.get('proxyAuthTo')).toBe(PREVIEW_CALLBACK)
  // The CSRF value is bound to this browser before it leaves.
  expect(location.searchParams.get('state')).not.toBe(null)
  expect(getSetCookies(response)[0]).toContain('diffs-github-oauth-state')
})

test('production never proxies, even with a dev worker configured', async () => {
  const response = await handleGitHubLoginRequest(new Request(`${ORIGIN}/api/auth/github/login`), {
    ...AUTH,
    previewConfig: PROXY_CONFIG,
  })

  expect(new URL(response.headers.get('location') ?? '').origin).toBe('https://github.com')
})

test('the dev worker stuffs state and keeps no cookie of its own', async () => {
  const login = new URL(`${DEV_WORKER}/api/auth/github/login`)
  login.searchParams.set('proxyAuthTo', PREVIEW_CALLBACK)
  login.searchParams.set('state', 'preview-csrf')

  const response = await handleGitHubLoginRequest(new Request(login), {
    ...AUTH,
    previewConfig: PROXY_CONFIG,
  })

  const authorize = new URL(response.headers.get('location') ?? '')
  expect(authorize.origin).toBe('https://github.com')
  // Authorizes against its own registered callback, not the preview's.
  expect(authorize.searchParams.get('redirect_uri')).toBe(`${DEV_WORKER}/api/auth/github/callback`)
  const proxyState = decodeProxyState(authorize.searchParams.get('state'))
  expect(proxyState).toEqual({csrf: 'preview-csrf', proxyAuthTo: PREVIEW_CALLBACK})
  // Nothing to lose or collide across the round trip.
  expect(getSetCookies(response)).toEqual([])
})

test.each([
  ['another site entirely', 'https://evil.example.com/api/auth/github/callback'],
  [
    'a look-alike host',
    'https://pr-40-revision-city-dev.nullserve.workers.dev.evil.com/api/auth/github/callback',
  ],
])('the dev worker will not proxy to %s', async (_case, proxyAuthTo) => {
  const login = new URL(`${DEV_WORKER}/api/auth/github/login`)
  login.searchParams.set('proxyAuthTo', proxyAuthTo)
  login.searchParams.set('state', 'preview-csrf')

  const response = await handleGitHubLoginRequest(new Request(login), {
    ...AUTH,
    previewConfig: PROXY_CONFIG,
  })

  // Falls back to an ordinary sign-in here rather than carrying a target it
  // would later aim a live code at.
  const authorize = new URL(response.headers.get('location') ?? '')
  expect(decodeProxyState(authorize.searchParams.get('state'))).toBeUndefined()
  expect(getSetCookies(response)[0]).toContain('diffs-github-oauth-state')
})

test('the dev worker hands the code back without exchanging it', async () => {
  const state = encodeProxyState({csrf: 'preview-csrf', proxyAuthTo: PREVIEW_CALLBACK})
  const fetchImpl = stubGitHubFetch()

  const response = await handleGitHubOAuthCallbackRequest(
    new Request(`${DEV_WORKER}/api/auth/github/callback?code=the-code&state=${state}`),
    {...AUTH, fetch: fetchImpl, previewConfig: PROXY_CONFIG},
  )

  const location = new URL(response.headers.get('location') ?? '')
  expect(location.origin).toBe(PREVIEW)
  expect(location.searchParams.get('code')).toBe('the-code')
  expect(location.searchParams.get('state')).toBe('preview-csrf')
  // No token minted here, and none handed across: only the code travels.
  expect(fetchImpl).not.toHaveBeenCalled()
  expect(
    getSetCookies(response).some((header) => header.startsWith('revision-city-session=')),
  ).toBe(false)
})

test('the dev worker refuses a target that is not a preview callback', async () => {
  const state = encodeProxyState({
    csrf: 'preview-csrf',
    proxyAuthTo: 'https://evil.example.com/api/auth/github/callback',
  })

  const response = await handleGitHubOAuthCallbackRequest(
    new Request(`${DEV_WORKER}/api/auth/github/callback?code=the-code&state=${state}`),
    {...AUTH, fetch: stubGitHubFetch(), previewConfig: PROXY_CONFIG},
  )

  expect(response.status).toBe(400)
  expect(response.headers.get('location')).toBe(null)
})

// A preview-shaped host on some other workers.dev subdomain, which this
// account does not control.
const FOREIGN_PREVIEW_CALLBACK =
  'https://pr-40-revision-city-dev.other.workers.dev/api/auth/github/callback'

test('the dev worker will not proxy to a preview on another subdomain', async () => {
  const login = new URL(`${DEV_WORKER}/api/auth/github/login`)
  login.searchParams.set('proxyAuthTo', FOREIGN_PREVIEW_CALLBACK)
  login.searchParams.set('state', 'preview-csrf')

  const response = await handleGitHubLoginRequest(new Request(login), {
    ...AUTH,
    previewConfig: PROXY_CONFIG,
  })

  const authorize = new URL(response.headers.get('location') ?? '')
  expect(decodeProxyState(authorize.searchParams.get('state'))).toBeUndefined()
})

test('the dev worker refuses to hand a code to a preview on another subdomain', async () => {
  const state = encodeProxyState({csrf: 'preview-csrf', proxyAuthTo: FOREIGN_PREVIEW_CALLBACK})

  const response = await handleGitHubOAuthCallbackRequest(
    new Request(`${DEV_WORKER}/api/auth/github/callback?code=the-code&state=${state}`),
    {...AUTH, fetch: stubGitHubFetch(), previewConfig: PROXY_CONFIG},
  )

  expect(response.status).toBe(400)
  expect(response.headers.get('location')).toBe(null)
})

test('production runs an ordinary sign-in when asked to proxy', async () => {
  const login = new URL(`${ORIGIN}/api/auth/github/login`)
  login.searchParams.set('proxyAuthTo', PREVIEW_CALLBACK)
  login.searchParams.set('state', 'preview-csrf')

  const response = await handleGitHubLoginRequest(new Request(login), {
    ...AUTH,
    previewConfig: PROXY_CONFIG,
  })

  const authorize = new URL(response.headers.get('location') ?? '')
  expect(authorize.origin).toBe('https://github.com')
  expect(decodeProxyState(authorize.searchParams.get('state'))).toBeUndefined()
  expect(getSetCookies(response)[0]).toContain('diffs-github-oauth-state')
})

test('production never forwards a code off the site', async () => {
  const state = encodeProxyState({csrf: 'preview-csrf', proxyAuthTo: PREVIEW_CALLBACK})
  const fetchImpl = stubGitHubFetch()

  const response = await handleGitHubOAuthCallbackRequest(
    new Request(`${ORIGIN}/api/auth/github/callback?code=the-code&state=${state}`),
    {...AUTH, fetch: fetchImpl},
  )

  expect(response.status).toBe(400)
  expect(response.headers.get('location')).toBe(null)
  expect(fetchImpl).not.toHaveBeenCalled()
})

test('the preview exchanges the code against the redirect_uri that authorized it', async () => {
  const loginResponse = await handleGitHubLoginRequest(
    new Request(`${PREVIEW}/api/auth/github/login?returnTo=/diffs/o/r/pull/1`),
    {...AUTH, previewConfig: PROXY_CONFIG},
  )
  const stateCookie = cookiePair(getSetCookies(loginResponse)[0] ?? '')
  const csrf = new URL(loginResponse.headers.get('location') ?? '').searchParams.get('state')

  const fetchImpl = stubGitHubFetch()
  const response = await handleGitHubOAuthCallbackRequest(
    new Request(`${PREVIEW}/api/auth/github/callback?code=the-code&state=${csrf}`, {
      headers: {cookie: stateCookie},
    }),
    {...AUTH, fetch: fetchImpl, previewConfig: PROXY_CONFIG},
  )

  // GitHub requires the exchange to present the same redirect_uri the authorize
  // used, which was the dev worker's callback, not the preview's.
  const [, init] = fetchImpl.mock.calls[0] ?? []

  const body = init?.body instanceof URLSearchParams ? init.body : undefined
  expect(body?.get('redirect_uri')).toBe(`${DEV_WORKER}/api/auth/github/callback`)
  expect(response.headers.get('location')).toBe('/diffs/o/r/pull/1')
  expect(
    getSetCookies(response).some((header) => header.startsWith('revision-city-session=')),
  ).toBe(true)
})

test('the preview refuses a code whose csrf does not match its cookie', async () => {
  const loginResponse = await handleGitHubLoginRequest(
    new Request(`${PREVIEW}/api/auth/github/login`),
    {
      ...AUTH,
      previewConfig: PROXY_CONFIG,
    },
  )
  const stateCookie = cookiePair(getSetCookies(loginResponse)[0] ?? '')

  const fetchImpl = stubGitHubFetch()
  const response = await handleGitHubOAuthCallbackRequest(
    new Request(`${PREVIEW}/api/auth/github/callback?code=the-code&state=not-the-csrf`, {
      headers: {cookie: stateCookie},
    }),
    {...AUTH, fetch: fetchImpl, previewConfig: PROXY_CONFIG},
  )

  expect(response.status).toBe(400)
  expect(fetchImpl).not.toHaveBeenCalled()
})
