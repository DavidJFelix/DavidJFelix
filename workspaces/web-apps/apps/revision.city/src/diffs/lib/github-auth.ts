import {
  type Accounts,
  endAccountSession,
  readAccountSession,
  SESSION_LIFETIME_MS,
  startAccountSession,
} from '@/accounts/lib/account-session'
import type {GitHubUser} from '@/accounts/lib/account-store'
import {readSessionId} from '@/accounts/lib/session-id'
import {openText, sealText, type TokenKeyring} from '@/accounts/lib/token-cipher'
import {readWorkerAccounts} from '@/accounts/worker-accounts'
import {createGitHubApiUrl, createGitHubHeaders, type GitHubFetch} from '@/lib/github-http'
import {isRecord, readOptionalString} from '@/lib/json-read'

import {resolveGitHubManageAccessURL} from './github-repo-access'
import {isNullish} from './nullish'
import {
  decodeProxyState,
  encodeProxyState,
  isSignInBroker,
  type PreviewAuthConfig,
  parseProxyCallbackURL,
  readPreviewAuthConfig,
  shouldProxySignIn,
} from './preview-auth'

const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize'
const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token'
// A slow GitHub must not hold up the disconnect.
const TOKEN_REVOKE_TIMEOUT_MS = 3000

export const SESSION_COOKIE_NAME = 'revision-city-session'
// The cookie that held the GitHub token before the account database.
const OLD_SESSION_COOKIE_NAME = 'diffs-github-auth'
const STATE_COOKIE_NAME = 'diffs-github-oauth-state'
const STATE_LIFETIME_MS = 10 * 60 * 1000
const STATE_CONTEXT = 'oauth-state'
const DEFAULT_RETURN_PATH = '/diffs'
const CALLBACK_PATH = '/api/auth/github/callback'
const LOGIN_PATH = '/api/auth/github/login'
// The session is read under /api and set from redirects landing on /diffs, so
// the cookie is site-wide rather than scoped to either subtree.
const COOKIE_PATH = '/'

export interface GitHubAppCredentials {
  clientId: string
  clientSecret: string
}

export interface GitHubAuthOptions {
  credentials?: GitHubAppCredentials
  fetch?: GitHubFetch
  previewConfig?: PreviewAuthConfig
  readAccounts?: () => Promise<Accounts | undefined>
}

export interface GitHubAuthSession {
  accessToken: string
  login: string
  avatarUrl: string
}

export interface ResolvedGitHubAuth {
  session: GitHubAuthSession | undefined
  setCookieHeaders: readonly string[]
}

// Starts the GitHub App web flow: binds a random state value to this browser
// via a short-lived cookie, then forwards to GitHub's authorize page.
export async function handleGitHubLoginRequest(
  request: Request,
  options: GitHubAuthOptions = {},
): Promise<Response> {
  const credentials = options.credentials ?? readGitHubAppCredentials()
  if (isNullish(credentials)) {
    return createAuthUnavailableResponse()
  }
  const accounts = await readAccountsOf(options)
  if (isNullish(accounts)) {
    return createAuthUnavailableResponse()
  }

  const requestURL = new URL(request.url)
  const returnPath = sanitizeReturnPath(requestURL.searchParams.get('returnTo'))
  const state = crypto.randomUUID()
  const secure = isSecureRequest(requestURL)
  const previewConfig = options.previewConfig ?? readPreviewAuthConfig()
  const stateCookieParams = {
    keyring: accounts.keyring,
    host: requestURL.host,
    now: new Date(),
    secure,
  }

  // A per-PR preview cannot be an OAuth redirect target -- GitHub rejects a
  // redirect_uri it does not know, and per-PR hostnames cannot be registered
  // ahead of time. So the preview binds a CSRF value to this browser and asks
  // the dev worker to run the dance and send the code back to its callback.
  if (shouldProxySignIn(requestURL, previewConfig)) {
    const proxyLogin = new URL(LOGIN_PATH, previewConfig.proxyURL)
    proxyLogin.searchParams.set('proxyAuthTo', `https://${requestURL.hostname}${CALLBACK_PATH}`)
    proxyLogin.searchParams.set('state', state)
    return createRedirectResponse(proxyLogin.href, [
      await serializeStateCookie({
        ...stateCookieParams,
        stateCookie: {
          state,
          returnPath,
          // The exchange must present the same redirect_uri the authorize used,
          // and that was the dev worker's callback, not this preview's.
          exchangeRedirectURI: new URL(CALLBACK_PATH, previewConfig.proxyURL).href,
        },
      }),
    ])
  }

  // Running the dance for a preview, on the dev worker only: everything needed
  // to finish rides in the `state` GitHub echoes back, so nothing is stored
  // here. The requested callback is validated now and again on the way back.
  const isBroker = isSignInBroker(requestURL, previewConfig)
  const proxyAuthTo = isBroker
    ? parseProxyCallbackURL(requestURL.searchParams.get('proxyAuthTo'), previewConfig)
    : undefined
  const proxyCSRF = requestURL.searchParams.get('state')
  const isProxying = !isNullish(proxyAuthTo) && !isNullish(proxyCSRF) && proxyCSRF !== ''

  const authorizeURL = new URL(GITHUB_AUTHORIZE_URL)
  authorizeURL.searchParams.set('client_id', credentials.clientId)
  authorizeURL.searchParams.set('redirect_uri', new URL(CALLBACK_PATH, requestURL).href)
  authorizeURL.searchParams.set(
    'state',
    isProxying ? encodeProxyState({csrf: proxyCSRF, proxyAuthTo}) : state,
  )

  // A proxied sign-in leaves no cookie here: the preview holds the only state
  // that matters, and this worker is just a registered redirect target.
  return createRedirectResponse(
    authorizeURL.href,
    isProxying
      ? []
      : [await serializeStateCookie({...stateCookieParams, stateCookie: {state, returnPath}})],
  )
}

// Completes the web flow: verifies the state cookie, exchanges the code for a
// user access token, and starts an account session. The browser gets only the
// session id. The token stays on the server, encrypted.
export async function handleGitHubOAuthCallbackRequest(
  request: Request,
  options: GitHubAuthOptions = {},
): Promise<Response> {
  const credentials = options.credentials ?? readGitHubAppCredentials()
  if (isNullish(credentials)) {
    return createAuthUnavailableResponse()
  }

  const requestURL = new URL(request.url)
  const secure = isSecureRequest(requestURL)
  const clearStateCookie = serializeExpiredCookie(STATE_COOKIE_NAME, secure)
  const accounts = await readAccountsOf(options)
  if (isNullish(accounts)) {
    return withSetCookieHeaders(createAuthUnavailableResponse(), [clearStateCookie])
  }
  const stateCookie = await readStateCookie({
    request,
    keyring: accounts.keyring,
    host: requestURL.host,
    now: new Date(),
  })
  const returnPath = stateCookie?.returnPath ?? DEFAULT_RETURN_PATH

  // The user declined authorization (or GitHub reported another error): land
  // back where they started, signed out, instead of surfacing an error page.
  if (!isNullish(requestURL.searchParams.get('error'))) {
    return createRedirectResponse(returnPath, [clearStateCookie])
  }

  const code = requestURL.searchParams.get('code')
  const state = requestURL.searchParams.get('state')

  // Running the dance for a preview, on the dev worker only: hand the code to
  // the callback it asked for and stop. Checked before the state cookie because
  // there is deliberately no cookie here -- `state` carried everything across
  // the round trip. The target is re-validated rather than trusted: it came back
  // through GitHub, and the allowlist is what keeps a code from being aimed
  // anywhere else.
  const previewConfig = options.previewConfig ?? readPreviewAuthConfig()
  const proxyState = isSignInBroker(requestURL, previewConfig) ? decodeProxyState(state) : undefined
  if (!isNullish(code) && !isNullish(proxyState)) {
    const proxyAuthTo = parseProxyCallbackURL(proxyState.proxyAuthTo, previewConfig)
    if (isNullish(proxyAuthTo)) {
      return createAuthTextResponse('Invalid sign-in target. Start the sign-in again.', 400, [
        clearStateCookie,
      ])
    }
    const target = new URL(proxyAuthTo)
    target.searchParams.set('code', code)
    target.searchParams.set('state', proxyState.csrf)
    return createRedirectResponse(target.href, [clearStateCookie])
  }

  const stateIsVerified =
    !isNullish(code) && !isNullish(state) && !isNullish(stateCookie) && state === stateCookie.state
  if (!stateIsVerified) {
    // GitHub also sends the browser here after the app is installed or its
    // repository selection changes (?setup_action=install|update). That flow
    // starts on github.com rather than at our /login, so there is no state
    // cookie binding it to this browser and the accompanying code must not be
    // exchanged. The installation itself already succeeded, so land the
    // visitor back in the app instead of reporting a failed sign-in.
    if (!isNullish(requestURL.searchParams.get('setup_action'))) {
      return handleGitHubInstallationSetupRedirect({request, options, returnPath, clearStateCookie})
    }
    return createAuthTextResponse('Invalid OAuth state. Start the sign-in again.', 400, [
      clearStateCookie,
    ])
  }

  const fetcher = options.fetch ?? fetch
  const grant = await requestGitHubTokenGrant(
    {
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      code,
      // A borrowed sign-in authorized against the stable origin's callback, and
      // GitHub requires the exchange to present that same value.
      redirect_uri: stateCookie.exchangeRedirectURI ?? new URL(CALLBACK_PATH, requestURL).href,
    },
    fetcher,
  )
  if (grant.kind === 'unavailable' && grant.status === 429) {
    return createAuthTextResponse(
      'GitHub is limiting sign-in requests from revision.city right now. Try again in a few minutes.',
      503,
      [clearStateCookie],
    )
  }
  if (grant.kind !== 'granted') {
    return createAuthTextResponse('GitHub sign-in failed. Try again.', 502, [clearStateCookie])
  }

  const githubUser = await fetchGitHubUser(grant.grant.accessToken, fetcher)
  if (isNullish(githubUser)) {
    return createAuthTextResponse('GitHub sign-in failed. Try again.', 502, [clearStateCookie])
  }

  const sessionId = await startAccountSession({
    accounts,
    githubUser,
    grant: grant.grant,
    host: requestURL.host,
    now: new Date(),
  })
  return createRedirectResponse(returnPath, [
    clearStateCookie,
    serializeExpiredCookie(OLD_SESSION_COOKIE_NAME, secure),
    serializeCookie({
      name: SESSION_COOKIE_NAME,
      value: sessionId,
      maxAgeSeconds: SESSION_LIFETIME_MS / 1000,
      secure,
    }),
  ])
}

interface HandleGitHubInstallationSetupRedirectParams {
  request: Request
  options: GitHubAuthOptions
  returnPath: string
  clearStateCookie: string
}

// Lands a visitor returning from GitHub's app installation flow. A signed-in
// visitor's token already sees the new installation, so they go straight back
// to where they were; anyone else is routed through the normal sign-in, which
// binds a fresh state to this browser -- GitHub has just been authorized, so
// that round-trip completes without another prompt.
async function handleGitHubInstallationSetupRedirect({
  request,
  options,
  returnPath,
  clearStateCookie,
}: HandleGitHubInstallationSetupRedirectParams): Promise<Response> {
  const auth = await resolveGitHubAuth(request, options)
  if (!isNullish(auth.session)) {
    return createRedirectResponse(returnPath, [clearStateCookie, ...auth.setCookieHeaders])
  }

  // The login handler issues its own state cookie, so the stale one is not
  // cleared here -- a clear appended after it would win and break the flow.
  const loginURL = new URL('/api/auth/github/login', request.url)
  loginURL.searchParams.set('returnTo', returnPath)
  return withSetCookieHeaders(
    await handleGitHubLoginRequest(new Request(loginURL), options),
    auth.setCookieHeaders,
  )
}

// Ends the session of this browser only, so a copy of the cookie stops working
// at sign-out and the other sessions of the user stay. A browser sends its
// Origin header with every POST, so a request that names another site is
// refused.
export async function handleGitHubLogoutRequest(
  request: Request,
  options: GitHubAuthOptions = {},
): Promise<Response> {
  const requestURL = new URL(request.url)
  const origin = request.headers.get('origin')
  if (!isNullish(origin) && origin !== requestURL.origin) {
    return createAuthTextResponse('Sign out from this site.', 403)
  }
  const returnPath = sanitizeReturnPath(requestURL.searchParams.get('returnTo'))
  const sessionId = readSessionId(
    parseCookies(request.headers.get('cookie')).get(SESSION_COOKIE_NAME),
  )
  const accounts = isNullish(sessionId) ? undefined : await readAccountsOf(options)
  if (!isNullish(sessionId) && !isNullish(accounts)) {
    await endAccountSession({accounts, sessionId, now: new Date()})
  }
  const secure = isSecureRequest(requestURL)
  return createRedirectResponse(returnPath, [
    serializeExpiredCookie(SESSION_COOKIE_NAME, secure),
    serializeExpiredCookie(OLD_SESSION_COOKIE_NAME, secure),
  ])
}

// Revokes the token at GitHub, deletes the connection and ends every session of
// the user, so no browser stays signed in. The revoke is best effort: a failure
// is logged and the disconnect goes on.
export async function handleGitHubDisconnectRequest(
  request: Request,
  options: GitHubAuthOptions = {},
): Promise<Response> {
  const requestURL = new URL(request.url)
  const origin = request.headers.get('origin')
  if (!isNullish(origin) && origin !== requestURL.origin) {
    return createAuthTextResponse('Disconnect GitHub from this site.', 403)
  }
  const sessionId = readSessionId(
    parseCookies(request.headers.get('cookie')).get(SESSION_COOKIE_NAME),
  )
  const accounts = isNullish(sessionId) ? undefined : await readAccountsOf(options)
  const now = new Date()
  const account =
    isNullish(sessionId) || isNullish(accounts)
      ? undefined
      : await readAccountSession({accounts, sessionId, host: requestURL.host, now})
  const credentials = options.credentials ?? readGitHubAppCredentials()
  if (!isNullish(account) && !isNullish(credentials)) {
    await revokeGitHubToken({
      token: account.accessToken,
      credentials,
      fetcher: options.fetch ?? fetch,
    })
  }
  if (!isNullish(account) && !isNullish(accounts)) {
    await accounts.store.disconnectUser({userId: account.userId, disconnectedAt: now})
  }
  const secure = isSecureRequest(requestURL)
  return createRedirectResponse(sanitizeReturnPath(requestURL.searchParams.get('returnTo')), [
    serializeExpiredCookie(SESSION_COOKIE_NAME, secure),
    serializeExpiredCookie(OLD_SESSION_COOKIE_NAME, secure),
  ])
}

// Forwards a signed-in visitor to GitHub's own page for editing which
// repositories the app can read. The destination depends on how many
// installations they have, so it is resolved on the click rather than on every
// page load. Signing in is a prerequisite, not a separate errand, so a stale or
// missing session starts the sign-in instead of reporting an error.
export async function handleGitHubManageAccessRequest(
  request: Request,
  options: GitHubAuthOptions = {},
): Promise<Response> {
  const auth = await resolveGitHubAuth(request, options)
  if (isNullish(auth.session)) {
    return withSetCookieHeaders(
      await handleGitHubLoginRequest(request, options),
      auth.setCookieHeaders,
    )
  }

  const manageAccessURL = await resolveGitHubManageAccessURL({
    fetch: options.fetch,
    login: auth.session.login,
    token: auth.session.accessToken,
  })
  return createRedirectResponse(manageAccessURL, auth.setCookieHeaders)
}

// Reports whether the browser holds a usable session so the UI can render the
// sign-in state without ever seeing the token.
export async function handleGitHubSessionRequest(
  request: Request,
  options: GitHubAuthOptions = {},
): Promise<Response> {
  const auth = await resolveGitHubAuth(request, options)
  const body = isNullish(auth.session)
    ? {authenticated: false}
    : {
        authenticated: true,
        login: auth.session.login,
        avatarUrl: auth.session.avatarUrl,
      }
  const response = Response.json(body, {
    headers: {'Cache-Control': 'no-store', Vary: 'Cookie'},
  })
  return withSetCookieHeaders(response, auth.setCookieHeaders)
}

// Reports what this deployment needs registered for sign-in to work, so setting
// up a new origin -- a per-PR preview especially -- is a copy-paste rather than
// a guess. Every deploy derives its OAuth callback from the host it is served
// on, and GitHub rejects a redirect_uri it does not already know, so a preview
// stays signed out until its own callback URL is added to the GitHub App.
//
// Safe to expose: `configured` is a presence check, never a value, and the
// callback URL is built from the requested host, which the caller already knows.
export async function handleGitHubAuthConfigRequest(
  request: Request,
  options: GitHubAuthOptions = {},
): Promise<Response> {
  const credentials = options.credentials ?? readGitHubAppCredentials()
  return Response.json(
    {
      configured: !isNullish(credentials) && !isNullish(await readAccountsOf(options)),
      callbackURL: new URL(CALLBACK_PATH, new URL(request.url)).href,
    },
    {headers: {'Cache-Control': 'no-store'}},
  )
}

// Callers must forward setCookieHeaders. Without the database or the key secret
// the cookie stays, so the session works again when they come back.
export async function resolveGitHubAuth(
  request: Request,
  options: GitHubAuthOptions = {},
): Promise<ResolvedGitHubAuth> {
  const requestURL = new URL(request.url)
  const secure = isSecureRequest(requestURL)
  const cookies = parseCookies(request.headers.get('cookie'))
  const clearOldCookie = cookies.has(OLD_SESSION_COOKIE_NAME)
    ? [serializeExpiredCookie(OLD_SESSION_COOKIE_NAME, secure)]
    : []
  const cookieValue = cookies.get(SESSION_COOKIE_NAME)
  if (isNullish(cookieValue)) {
    return {session: undefined, setCookieHeaders: clearOldCookie}
  }

  const clearCookies = [...clearOldCookie, serializeExpiredCookie(SESSION_COOKIE_NAME, secure)]
  const sessionId = readSessionId(cookieValue)
  if (isNullish(sessionId)) {
    return {session: undefined, setCookieHeaders: clearCookies}
  }
  const accounts = await readAccountsOf(options)
  if (isNullish(accounts)) {
    return {session: undefined, setCookieHeaders: clearOldCookie}
  }
  const account = await readAccountSession({
    accounts,
    sessionId,
    host: requestURL.host,
    now: new Date(),
  })
  if (isNullish(account)) {
    return {session: undefined, setCookieHeaders: clearCookies}
  }
  const {accessToken, login, avatarUrl} = account
  return {session: {accessToken, login, avatarUrl}, setCookieHeaders: clearOldCookie}
}

function readAccountsOf(options: GitHubAuthOptions): Promise<Accounts | undefined> {
  return (options.readAccounts ?? readWorkerAccounts)()
}

export function withSetCookieHeaders(
  response: Response,
  setCookieHeaders: readonly string[],
): Response {
  for (const header of setCookieHeaders) {
    response.headers.append('Set-Cookie', header)
  }
  return response
}

// Also the credentials behind the share cards' public lookups (see
// github-public-pull-request.ts) and a signed-out diff's API fallback (see
// diff-endpoint.ts), which send them as basic auth for the app's rate limit and
// never as a user.
export function readGitHubAppCredentials(): GitHubAppCredentials | undefined {
  const clientId = process.env.GITHUB_APP_CLIENT_ID
  const clientSecret = process.env.GITHUB_APP_CLIENT_SECRET
  if (isNullish(clientId) || clientId === '' || isNullish(clientSecret) || clientSecret === '') {
    return undefined
  }
  return {clientId, clientSecret}
}

interface GitHubTokenGrant {
  accessToken: string
  accessTokenExpiresAt: Date | undefined
}

type GitHubTokenGrantOutcome = 'refused' | 'unavailable'

type GitHubTokenGrantResult =
  | {kind: 'granted'; grant: GitHubTokenGrant}
  | {kind: 'refused'}
  | {kind: 'unavailable'; status?: number}

// github.com sometimes answers the exchange with 429 (three in a row on
// 2026-11-12). Which layer sends it is not known yet, so the failure log keeps
// the headers. A retry sends the same code. If the 429 used up the code, the
// retry gets bad_verification_code and the sign-in fails as it did before.
const TOKEN_GRANT_ATTEMPTS = 3

// GitHub reports failures as 200s with an `error` field too. A body with an
// `error` field is a refusal. Any other failure (a 5xx, a body that is not
// JSON, a network error) is unavailable.
async function requestGitHubTokenGrant(
  body: Record<string, string>,
  fetcher: GitHubFetch,
  attemptsLeft = TOKEN_GRANT_ATTEMPTS,
): Promise<GitHubTokenGrantResult> {
  const result = await requestGitHubTokenGrantOnce(body, fetcher)
  const isThrottled = result.kind === 'unavailable' && result.status === 429
  return isThrottled && attemptsLeft > 1
    ? requestGitHubTokenGrant(body, fetcher, attemptsLeft - 1)
    : result
}

async function requestGitHubTokenGrantOnce(
  body: Record<string, string>,
  fetcher: GitHubFetch,
): Promise<GitHubTokenGrantResult> {
  try {
    const response = await fetcher(GITHUB_TOKEN_URL, {
      method: 'POST',
      headers: {...createGitHubHeaders({}), Accept: 'application/json'},
      body: new URLSearchParams(body),
    })
    const text = await response.text()
    const data = parseJSON(text)
    if (
      !response.ok ||
      !isRecord(data) ||
      typeof data.access_token !== 'string' ||
      data.access_token === ''
    ) {
      const error = isRecord(data) ? readOptionalString(data.error) : undefined
      const outcome = isNullish(error) ? 'unavailable' : 'refused'
      logGitHubAuthFailure({
        step: 'code exchange',
        status: response.status,
        outcome,
        error,
        errorDescription: isRecord(data) ? readOptionalString(data.error_description) : undefined,
        retryAfter: response.headers.get('retry-after') ?? undefined,
        headers: readHeadersForLog(response.headers),
        // Only a body that is not JSON, such as an HTML block page. A JSON body
        // can hold a token, and its error fields are logged above.
        bodyStart: isNullish(data) ? text.slice(0, BODY_LOG_LENGTH) : undefined,
      })
      return outcome === 'refused'
        ? {kind: 'refused'}
        : {kind: 'unavailable', status: response.status}
    }

    return {
      kind: 'granted',
      grant: {
        accessToken: data.access_token,
        accessTokenExpiresAt: readExpiry(new Date(), data.expires_in),
      },
    }
  } catch (error) {
    logGitHubAuthFailure({step: 'code exchange', outcome: 'unavailable', error: String(error)})
    return {kind: 'unavailable'}
  }
}

async function fetchGitHubUser(
  token: string,
  fetcher: GitHubFetch,
): Promise<GitHubUser | undefined> {
  try {
    const response = await fetcher(createGitHubApiUrl({path: '/user'}), {
      headers: createGitHubHeaders({media: 'json', authorization: {kind: 'token', token}}),
    })
    const data = await readJSONBody(response)
    if (
      !response.ok ||
      !isRecord(data) ||
      typeof data.id !== 'number' ||
      typeof data.login !== 'string' ||
      data.login === ''
    ) {
      logGitHubAuthFailure({
        step: 'user lookup',
        status: response.status,
        error: isRecord(data) ? (readOptionalString(data.message) ?? 'no login') : 'no login',
      })
      return undefined
    }
    return {
      githubUserId: data.id,
      login: data.login,
      avatarUrl: readOptionalString(data.avatar_url) ?? '',
    }
  } catch (error) {
    logGitHubAuthFailure({step: 'user lookup', error: String(error)})
    return undefined
  }
}

// Enough of a block page to name who sent it, short enough for one log line.
const BODY_LOG_LENGTH = 500

// Every response header except Set-Cookie, so a throttled answer shows which
// layer sent it (Server, X-GitHub-Request-Id, CF-Ray and the rate limit headers).
function readHeadersForLog(headers: Headers): Record<string, string> {
  return Object.fromEntries([...headers].filter(([name]) => name !== 'set-cookie'))
}

function parseJSON(text: string): unknown {
  try {
    const data: unknown = JSON.parse(text)
    return data
  } catch {
    return undefined
  }
}

// GitHub also puts the cause of a 4xx or 5xx in a JSON body, so the body is
// read on every status. A body that is not JSON gives undefined.
interface RevokeGitHubTokenParams {
  token: string
  credentials: GitHubAppCredentials
  fetcher: GitHubFetch
}

async function revokeGitHubToken({
  token,
  credentials,
  fetcher,
}: RevokeGitHubTokenParams): Promise<void> {
  try {
    const url = createGitHubApiUrl({path: `/applications/${credentials.clientId}/token`})
    const response = await fetcher(url, {
      method: 'DELETE',
      headers: {
        ...createGitHubHeaders({media: 'json', authorization: {kind: 'app', credentials}}),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({access_token: token}),
      signal: AbortSignal.timeout(TOKEN_REVOKE_TIMEOUT_MS),
    })
    if (response.status !== 204) {
      const data = await readJSONBody(response)
      logGitHubAuthFailure({
        step: 'token revoke',
        status: response.status,
        error: isRecord(data) ? readOptionalString(data.message) : undefined,
      })
    }
  } catch (error) {
    logGitHubAuthFailure({step: 'token revoke', error: String(error)})
  }
}

async function readJSONBody(response: Response): Promise<unknown> {
  try {
    const data: unknown = await response.json()
    return data
  } catch {
    return undefined
  }
}

type GitHubAuthStep = 'code exchange' | 'user lookup' | 'token revoke'

interface GitHubAuthFailure {
  step: GitHubAuthStep
  status?: number
  outcome?: GitHubTokenGrantOutcome
  // GitHub's error name or message, such as bad_verification_code. Never the
  // code or a token.
  error?: string
  errorDescription?: string
  retryAfter?: string
  headers?: Record<string, string>
  bodyStart?: string
}

// The sign-in answers most failed GitHub calls with a generic message, so the
// log is the only place that keeps the cause. Workers Logs keeps each field of
// the object separate.
function logGitHubAuthFailure(failure: GitHubAuthFailure): void {
  console.error({event: 'github auth failure', ...failure})
}

function readExpiry(now: Date, expiresInSeconds: unknown): Date | undefined {
  return typeof expiresInSeconds === 'number' && Number.isFinite(expiresInSeconds)
    ? new Date(now.getTime() + expiresInSeconds * 1000)
    : undefined
}

// Carries the borrowed-sign-in fields through as well: the callback needs to
// know whether it is standing in for a preview, and a preview needs the
// redirect_uri its authorize actually used.
interface GitHubOAuthStateCookie {
  state: string
  returnPath: string
  exchangeRedirectURI?: string
}

interface StateCookieParams {
  keyring: TokenKeyring
  host: string
  now: Date
}

interface SerializeStateCookieParams extends StateCookieParams {
  stateCookie: GitHubOAuthStateCookie
  secure: boolean
}

// Sealed for this host with the token keys, so a state cookie that another
// host or a script wrote does not verify.
async function serializeStateCookie({
  keyring,
  host,
  now,
  stateCookie,
  secure,
}: SerializeStateCookieParams): Promise<string> {
  const expiresAt = now.getTime() + STATE_LIFETIME_MS
  const sealed = await sealText({
    keyring,
    text: JSON.stringify({...stateCookie, expiresAt}),
    context: [STATE_CONTEXT, host],
  })
  return serializeCookie({
    name: STATE_COOKIE_NAME,
    value: `${sealed.keyVersion}.${sealed.ciphertext}`,
    maxAgeSeconds: STATE_LIFETIME_MS / 1000,
    secure,
  })
}

interface ReadStateCookieParams extends StateCookieParams {
  request: Request
}

async function readStateCookie({
  request,
  keyring,
  host,
  now,
}: ReadStateCookieParams): Promise<GitHubOAuthStateCookie | undefined> {
  const value = parseCookies(request.headers.get('cookie')).get(STATE_COOKIE_NAME)
  const [keyVersion, ciphertext] = value?.split('.') ?? []
  if (isNullish(keyVersion) || isNullish(ciphertext)) {
    return undefined
  }
  const opened = await openText({
    keyring,
    ciphertext,
    keyVersion: Number(keyVersion),
    context: [STATE_CONTEXT, host],
  })
  const payload = opened.isReadable ? parseJSON(opened.text) : undefined
  if (
    !isRecord(payload) ||
    typeof payload.state !== 'string' ||
    typeof payload.expiresAt !== 'number' ||
    payload.expiresAt <= now.getTime()
  ) {
    return undefined
  }
  return {
    state: payload.state,
    returnPath: sanitizeReturnPath(readOptionalString(payload.returnPath) ?? null),
    exchangeRedirectURI: readOptionalString(payload.exchangeRedirectURI),
  }
}

function parseCookies(header: string | null): Map<string, string> {
  const cookies = new Map<string, string>()
  if (isNullish(header)) {
    return cookies
  }

  for (const pair of header.split(';')) {
    const separatorIndex = pair.indexOf('=')
    if (separatorIndex <= 0) {
      continue
    }
    cookies.set(pair.slice(0, separatorIndex).trim(), pair.slice(separatorIndex + 1).trim())
  }
  return cookies
}

function serializeExpiredCookie(name: string, secure: boolean): string {
  return serializeCookie({name, value: '', maxAgeSeconds: 0, secure})
}

interface SerializeCookieParams {
  name: string
  value: string
  maxAgeSeconds: number
  secure: boolean
}

// HttpOnly keeps the cookie out of reach of page scripts; SameSite=Lax still
// sends the cookie on the top-level redirect back from github.com. `Secure` is
// dropped only for plain-HTTP local dev.
function serializeCookie({name, value, maxAgeSeconds, secure}: SerializeCookieParams): string {
  const attributes = [
    `${name}=${value}`,
    `Max-Age=${maxAgeSeconds}`,
    `Path=${COOKIE_PATH}`,
    'HttpOnly',
    'SameSite=Lax',
  ]
  if (secure) {
    attributes.push('Secure')
  }
  return attributes.join('; ')
}

const RETURN_PATH_BASE = new URL('https://return-path.invalid')

// The browser resolves the Location header with the URL rules. This parses the
// value with the same rules and sends only the parsed path, so the redirect
// after sign-in or sign-out stays on this site.
function sanitizeReturnPath(value: string | null): string {
  if (isNullish(value) || !value.startsWith('/')) {
    return DEFAULT_RETURN_PATH
  }
  const resolved = URL.parse(value, RETURN_PATH_BASE)
  if (resolved?.origin !== RETURN_PATH_BASE.origin || resolved.pathname.startsWith('//')) {
    return DEFAULT_RETURN_PATH
  }
  return `${resolved.pathname}${resolved.search}${resolved.hash}`
}

function isSecureRequest(url: URL): boolean {
  return url.protocol === 'https:'
}

function createRedirectResponse(location: string, setCookieHeaders: readonly string[]): Response {
  const response = new Response(null, {
    status: 302,
    headers: {Location: location, 'Cache-Control': 'no-store'},
  })
  return withSetCookieHeaders(response, setCookieHeaders)
}

function createAuthTextResponse(
  message: string,
  status: number,
  setCookieHeaders: readonly string[] = [],
): Response {
  const response = new Response(message, {
    status,
    headers: {'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store'},
  })
  return withSetCookieHeaders(response, setCookieHeaders)
}

function createAuthUnavailableResponse(): Response {
  return createAuthTextResponse(
    'GitHub sign-in is not configured. It needs GITHUB_APP_CLIENT_ID, GITHUB_APP_CLIENT_SECRET, GITHUB_TOKEN_KEYS and the DB binding.',
    503,
  )
}
