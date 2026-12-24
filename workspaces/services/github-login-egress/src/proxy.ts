const TOKEN_PATH = '/login/oauth/access_token'
const GITHUB_TOKEN_URL = `https://github.com${TOKEN_PATH}`
const GITHUB_TIMEOUT_MS = 4_000

// The headers that the Worker sends GitHub itself. GitHub must not get one that Cloudflare adds.
const HEADERS_TO_GITHUB = ['accept', 'content-type', 'user-agent']
const HEADERS_TO_WORKER = ['content-type', 'retry-after', 'x-github-request-id']

const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i

export interface ExchangeEvent {
  readonly event: 'exchange'
  readonly route: 'login-egress'
  readonly exchangeId: string | null
  readonly outcome: 'answered' | 'github_unreachable' | 'github_timeout'
  readonly status: number
  readonly durationMs: number
  readonly errorCode: string | null
}

export type GitHubFetch = (url: string, init: BunFetchRequestInit) => Promise<Response>

export interface HandleRequestParams {
  readonly request: Request
  readonly fetch: GitHubFetch
  readonly log: (event: ExchangeEvent) => void
  readonly timeoutMs?: number
}

export async function handleRequest(params: HandleRequestParams): Promise<Response> {
  const {method, url} = params.request
  const {pathname} = new URL(url)
  if (method === 'GET' && pathname === '/healthz') {
    return new Response()
  }
  return method === 'POST' && pathname === TOKEN_PATH
    ? exchange(params)
    : new Response(null, {status: 404, headers: {'x-login-egress': 'error'}})
}

async function exchange({request, fetch, log, timeoutMs}: HandleRequestParams): Promise<Response> {
  const form = await request.arrayBuffer()
  const startedAt = performance.now()
  const {response, outcome, errorCode} = await askGitHub({
    form,
    headers: pickHeaders(request.headers, HEADERS_TO_GITHUB),
    fetch,
    timeoutMs,
  })
  const exchangeId = request.headers.get('x-exchange-id')
  log({
    event: 'exchange',
    route: 'login-egress',
    exchangeId: exchangeId !== null && UUID.test(exchangeId) ? exchangeId : null,
    outcome,
    status: response.status,
    durationMs: Math.round(performance.now() - startedAt),
    errorCode,
  })
  return response
}

interface AskGitHubParams {
  readonly form: ArrayBuffer
  readonly headers: Record<string, string>
  readonly fetch: GitHubFetch
  readonly timeoutMs: number | undefined
}

type GitHubAnswer = Pick<ExchangeEvent, 'outcome' | 'errorCode'> & {readonly response: Response}

async function askGitHub({
  form,
  headers,
  fetch,
  timeoutMs = GITHUB_TIMEOUT_MS,
}: AskGitHubParams): Promise<GitHubAnswer> {
  try {
    const answer = await fetch(GITHUB_TOKEN_URL, {
      method: 'POST',
      headers,
      body: form,
      // A followed redirect can send the form to another address.
      redirect: 'manual',
      // Sign-ins are far apart, so a kept connection can be dead when the next one uses it.
      keepalive: false,
      signal: AbortSignal.timeout(timeoutMs),
    })
    // Read the body here, so that the time limit covers it too.
    const body = await answer.arrayBuffer()
    const response = new Response(body, {
      status: answer.status,
      headers: {...pickHeaders(answer.headers, HEADERS_TO_WORKER), 'x-login-egress': 'github'},
    })
    return {outcome: 'answered', errorCode: null, response}
  } catch (error) {
    const isTimeout = error instanceof Error && error.name === 'TimeoutError'
    const outcome = isTimeout ? 'github_timeout' : 'github_unreachable'
    const response = Response.json(
      {error: outcome},
      {status: isTimeout ? 504 : 502, headers: {'x-login-egress': 'error'}},
    )
    return {outcome, errorCode: readErrorCode(error), response}
  }
}

// Not the message: it can quote the request.
function readErrorCode(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'unknown'
  }
  return 'code' in error && typeof error.code === 'string' ? error.code : error.name
}

function pickHeaders(headers: Headers, names: readonly string[]): Record<string, string> {
  return Object.fromEntries(
    names.flatMap((name) => {
      const value = headers.get(name)
      return value === null ? [] : [[name, value]]
    }),
  )
}
