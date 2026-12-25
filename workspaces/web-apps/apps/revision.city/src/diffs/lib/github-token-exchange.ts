import {createGitHubHeaders, type GitHubFetch} from '@/lib/github-http'
import {isRecord, parseJSON, readOptionalString} from '@/lib/json-read'

import {isNullish} from './nullish'

const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token'
const LOGIN_EGRESS_TOKEN_URL = 'http://login-egress/login/oauth/access_token'
const EGRESS_TIMEOUT_MS = 5000
const DIRECT_TRIES = 3
const RATE_LIMIT_STATUS = 429

export interface EgressBinding {
  fetch: GitHubFetch
}

export interface EgressBindings {
  // The proxy that sends from our own AWS address.
  LOGIN_EGRESS?: EgressBinding
  GATEWAY_EGRESS?: EgressBinding
}

export interface GitHubTokenGrant {
  accessToken: string
  accessTokenExpiresAt: Date | undefined
}

interface UnavailableTokenGrant {
  kind: 'unavailable'
  status?: number
  retryAfterSeconds?: number
}

export type GitHubTokenGrantResult =
  | {kind: 'granted'; grant: GitHubTokenGrant}
  | {kind: 'refused'}
  | UnavailableTokenGrant

export interface RequestGitHubTokenGrantParams {
  form: Record<string, string>
  egress: EgressBindings
  fetch: GitHubFetch
}

export function requestGitHubTokenGrant({
  form,
  egress,
  fetch: directFetch,
}: RequestGitHubTokenGrantParams): Promise<GitHubTokenGrantResult> {
  const exchangeId = crypto.randomUUID()
  return tryRoutes({
    form,
    exchangeId,
    routes: createTokenExchangeRoutes({egress, exchangeId, fetch: directFetch}),
  })
}

type TokenExchangeRouteName = 'fargate' | 'gateway' | 'direct'

interface TokenExchangeRoute {
  name: TokenExchangeRouteName
  triesOnRateLimit: number
  timeoutMs?: number
  headers?: Record<string, string>
  send: (init: RequestInit) => Promise<Response>
  isGitHubAnswer: (response: Response) => boolean
}

interface CreateTokenExchangeRoutesParams {
  egress: EgressBindings
  exchangeId: string
  fetch: GitHubFetch
}

// In the order that the exchange tries them.
function createTokenExchangeRoutes({
  egress: {LOGIN_EGRESS, GATEWAY_EGRESS},
  exchangeId,
  fetch: directFetch,
}: CreateTokenExchangeRoutesParams): readonly TokenExchangeRoute[] {
  const fargate: TokenExchangeRoute | undefined = isNullish(LOGIN_EGRESS)
    ? undefined
    : {
        name: 'fargate',
        triesOnRateLimit: 1,
        timeoutMs: EGRESS_TIMEOUT_MS,
        headers: {'X-Exchange-Id': exchangeId},
        send: (init) => LOGIN_EGRESS.fetch(LOGIN_EGRESS_TOKEN_URL, init),
        isGitHubAnswer: (response) => response.headers.get('x-login-egress') === 'github',
      }
  const gateway: TokenExchangeRoute | undefined = isNullish(GATEWAY_EGRESS)
    ? undefined
    : {
        name: 'gateway',
        triesOnRateLimit: 1,
        timeoutMs: EGRESS_TIMEOUT_MS,
        send: (init) => GATEWAY_EGRESS.fetch(GITHUB_TOKEN_URL, init),
        isGitHubAnswer: () => true,
      }
  const direct: TokenExchangeRoute = {
    name: 'direct',
    triesOnRateLimit: DIRECT_TRIES,
    send: (init) => directFetch(GITHUB_TOKEN_URL, init),
    isGitHubAnswer: () => true,
  }
  return [fargate, gateway, direct].filter((route) => route !== undefined)
}

interface TryRoutesParams {
  form: Record<string, string>
  exchangeId: string
  routes: readonly TokenExchangeRoute[]
}

async function tryRoutes({
  form,
  exchangeId,
  routes,
}: TryRoutesParams): Promise<GitHubTokenGrantResult> {
  const [route, ...laterRoutes] = routes
  if (isNullish(route)) {
    return {kind: 'unavailable'}
  }
  const result = await tryRoute({form, exchangeId, route})
  if (result.kind !== 'unavailable') {
    return result
  }
  const triesLeft = route.triesOnRateLimit - 1
  const nextRoutes =
    result.status === RATE_LIMIT_STATUS && triesLeft > 0
      ? [{...route, triesOnRateLimit: triesLeft}, ...laterRoutes]
      : laterRoutes
  const nextResult = await tryRoutes({form, exchangeId, routes: nextRoutes})
  return nextResult.kind === 'unavailable' ? mergeUnavailable(result, nextResult) : nextResult
}

function mergeUnavailable(
  first: UnavailableTokenGrant,
  second: UnavailableTokenGrant,
): UnavailableTokenGrant {
  const isRateLimited = [first.status, second.status].includes(RATE_LIMIT_STATUS)
  const retryAfterSeconds = Math.max(first.retryAfterSeconds ?? 0, second.retryAfterSeconds ?? 0)
  return {
    kind: 'unavailable',
    status: isRateLimited ? RATE_LIMIT_STATUS : (second.status ?? first.status),
    retryAfterSeconds: retryAfterSeconds === 0 ? undefined : retryAfterSeconds,
  }
}

interface TryRouteParams {
  form: Record<string, string>
  exchangeId: string
  route: TokenExchangeRoute
}

async function tryRoute({
  form,
  exchangeId,
  route,
}: TryRouteParams): Promise<GitHubTokenGrantResult> {
  const startedAt = Date.now()
  const log = (fields: TokenExchangeLogFields) => {
    logTokenExchange({route: route.name, exchangeId, durationMs: Date.now() - startedAt, ...fields})
  }
  try {
    const response = await route.send({
      method: 'POST',
      headers: {...createGitHubHeaders({}), Accept: 'application/json', ...route.headers},
      body: new URLSearchParams(form),
      signal: isNullish(route.timeoutMs) ? undefined : AbortSignal.timeout(route.timeoutMs),
    })
    const text = await response.text()
    const data = parseJSON(text)
    const result = readTokenGrantResult({route, response, data})
    log({
      status: response.status,
      outcome: result.kind,
      ...(result.kind === 'granted' ? {} : readFailureLogFields({response, text, data})),
    })
    return result
  } catch (error) {
    log({outcome: 'unavailable', error: String(error)})
    return {kind: 'unavailable'}
  }
}

interface ReadTokenGrantResultParams {
  route: TokenExchangeRoute
  response: Response
  data: unknown
}

// GitHub reports a refusal as a 200 with an `error` field too.
function readTokenGrantResult({
  route,
  response,
  data,
}: ReadTokenGrantResultParams): GitHubTokenGrantResult {
  if (!route.isGitHubAnswer(response)) {
    return {kind: 'unavailable'}
  }
  const {status} = response
  if (status === RATE_LIMIT_STATUS) {
    return {kind: 'unavailable', status, retryAfterSeconds: readRetryAfterSeconds(response)}
  }
  if (status >= 500 || !isRecord(data)) {
    return {kind: 'unavailable', status}
  }
  const accessToken = readOptionalString(data.access_token)
  if (response.ok && !isNullish(accessToken)) {
    return {
      kind: 'granted',
      grant: {accessToken, accessTokenExpiresAt: readExpiry(new Date(), data.expires_in)},
    }
  }
  return isNullish(readOptionalString(data.error))
    ? {kind: 'unavailable', status}
    : {kind: 'refused'}
}

function readRetryAfterSeconds(response: Response): number | undefined {
  const seconds = Number.parseInt(response.headers.get('retry-after') ?? '', 10)
  return Number.isNaN(seconds) ? undefined : seconds
}

function readExpiry(now: Date, expiresInSeconds: unknown): Date | undefined {
  return typeof expiresInSeconds === 'number' && Number.isFinite(expiresInSeconds)
    ? new Date(now.getTime() + expiresInSeconds * 1000)
    : undefined
}

interface TokenExchangeLogFields {
  status?: number
  outcome: GitHubTokenGrantResult['kind']
  // Never the code or a token.
  error?: string
  errorDescription?: string
  retryAfter?: string
  headers?: Record<string, string>
  bodyStart?: string
}

interface TokenExchangeLog extends TokenExchangeLogFields {
  route: TokenExchangeRouteName
  exchangeId: string
  durationMs: number
}

// Workers Logs keeps each field of the object separate.
function logTokenExchange(fields: TokenExchangeLog): void {
  const step = 'code exchange'
  if (fields.outcome === 'granted') {
    console.info({event: 'github auth success', step, ...fields})
  } else {
    console.error({event: 'github auth failure', step, ...fields})
  }
}

// Enough of a block page to name who sent it, short enough for one log line.
const BODY_LOG_LENGTH = 500

interface ReadFailureLogFieldsParams {
  response: Response
  text: string
  data: unknown
}

function readFailureLogFields({
  response,
  text,
  data,
}: ReadFailureLogFieldsParams): Omit<TokenExchangeLogFields, 'outcome'> {
  const answer = isRecord(data) ? data : {}
  // GitHub can also send a token as form text, so a 2xx body never goes to the log.
  const isBlockPage = !response.ok && isNullish(data)
  return {
    error: readOptionalString(answer.error),
    errorDescription: readOptionalString(answer.error_description),
    retryAfter: response.headers.get('retry-after') ?? undefined,
    headers: readHeadersForLog(response.headers),
    bodyStart: isBlockPage ? text.slice(0, BODY_LOG_LENGTH) : undefined,
  }
}

function readHeadersForLog(headers: Headers): Record<string, string> {
  return Object.fromEntries([...headers].filter(([name]) => name !== 'set-cookie'))
}
