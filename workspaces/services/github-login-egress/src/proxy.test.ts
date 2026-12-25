import {expect, test} from 'bun:test'
import {type ExchangeEvent, type GitHubFetch, handleRequest} from './proxy'

const EXCHANGE_ID = '0b9f5c1e-5a55-4f0e-9d5e-2f1f6f0f7a11'
const CODE = 'one-time-code'
const CLIENT_SECRET = 'client-secret'
const TOKEN = 'ghu_access-token'
const FORM = `client_id=Iv1&client_secret=${CLIENT_SECRET}&code=${CODE}`
const TOKEN_ANSWER = `{"access_token": "${TOKEN}", "expires_in": 28800}`

interface SendParams {
  readonly github: GitHubFetch
  readonly path?: string
  readonly method?: string
  readonly headers?: Record<string, string>
}

interface Sent {
  readonly response: Response
  readonly body: string
  readonly events: readonly ExchangeEvent[]
  readonly urls: readonly string[]
}

async function send({
  github,
  path = '/login/oauth/access_token',
  method = 'POST',
  headers = {},
}: SendParams): Promise<Sent> {
  const events: ExchangeEvent[] = []
  const urls: string[] = []
  const response = await handleRequest({
    request: new Request(`http://login-egress${path}`, {
      method,
      headers: {
        accept: 'application/json',
        'content-type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'user-agent': 'revision.city',
        'x-exchange-id': EXCHANGE_ID,
        ...headers,
      },
      body: method === 'POST' ? FORM : undefined,
    }),
    fetch: (url, init) => {
      urls.push(url)
      return github(url, init)
    },
    log: (event) => events.push(event),
    timeoutMs: 100,
  })
  return {response, body: await response.text(), events, urls}
}

// Stands in for github.com on a local port, so that Bun's own fetch gives the answers and errors.
function serveGitHub(answer: (request: Request) => Response | Promise<Response>) {
  const server = Bun.serve({hostname: '127.0.0.1', port: 0, fetch: answer})
  const github: GitHubFetch = (url, init) => fetch(new URL(new URL(url).pathname, server.url), init)
  return {github, [Symbol.dispose]: () => server.stop(true)}
}

const answerWithToken = () => Response.json(JSON.parse(TOKEN_ANSWER))

const refuseConnection: GitHubFetch = (_url, init) => fetch('http://127.0.0.1:1', init)

const answerHeadersOnly = () =>
  new Response(
    new ReadableStream({
      start: (controller) => controller.enqueue(new TextEncoder().encode('{"access_')),
    }),
  )

test.each([
  {status: 200, body: TOKEN_ANSWER, contentType: 'application/json; charset=utf-8'},
  {status: 200, body: '{"error":"bad_verification_code"}', contentType: 'application/json'},
  {status: 302, body: '', contentType: 'text/html'},
  {status: 429, body: 'Please wait a few minutes', contentType: 'text/plain'},
  {status: 503, body: '<html>unicorn</html>', contentType: 'text/html'},
])('passes on the $status answer $body', async ({status, body, contentType}) => {
  using server = serveGitHub(
    () =>
      new Response(body, {
        status,
        headers: {
          'content-type': contentType,
          'retry-after': '300',
          'x-github-request-id': 'ABCD:1234',
          'set-cookie': 'session=1',
          location: 'https://example.com/',
        },
      }),
  )

  const sent = await send(server)

  expect(sent.response.status).toBe(status)
  expect(sent.body).toBe(body)
  expect(Object.fromEntries(sent.response.headers)).toEqual({
    'content-type': contentType,
    'retry-after': '300',
    'x-github-request-id': 'ABCD:1234',
    'x-login-egress': 'github',
  })
  expect(sent.events).toEqual([
    {
      event: 'exchange',
      route: 'login-egress',
      exchangeId: EXCHANGE_ID,
      outcome: 'answered',
      status,
      durationMs: expect.any(Number),
      errorCode: null,
    },
  ])
})

test('sends GitHub the form and only the headers that the Worker sends today', async () => {
  const seen: {body: string; headers: Record<string, string>}[] = []
  using server = serveGitHub(async (request) => {
    seen.push({body: await request.text(), headers: Object.fromEntries(request.headers)})
    return answerWithToken()
  })

  await send({...server, headers: {'cf-ray': '1', 'cf-worker': 'revision.city', cookie: 'a=b'}})

  expect(seen).toHaveLength(1)
  expect(seen[0]?.body).toBe(FORM)
  expect(seen[0]?.headers).toMatchObject({
    accept: 'application/json',
    'content-type': 'application/x-www-form-urlencoded;charset=UTF-8',
    'user-agent': 'revision.city',
  })
  expect(Object.keys(seen[0]?.headers ?? {})).not.toContainAnyValues([
    'cf-ray',
    'cf-worker',
    'cookie',
    'x-exchange-id',
  ])
})

test('answers 502 when GitHub is not reached', async () => {
  const sent = await send({github: refuseConnection})

  expect(sent.response.status).toBe(502)
  expect(sent.response.headers.get('x-login-egress')).toBe('error')
  expect(sent.body).toBe('{"error":"github_unreachable"}')
  expect(sent.events).toMatchObject([
    {outcome: 'github_unreachable', status: 502, errorCode: expect.any(String)},
  ])
  expect(sent.urls).toHaveLength(1)
})

test.each([
  {part: 'headers', answer: () => new Promise<Response>(() => {})},
  {part: 'body', answer: answerHeadersOnly},
])('answers 504 when the $part of the GitHub answer is too slow', async ({answer}) => {
  using server = serveGitHub(answer)

  const sent = await send(server)

  expect(sent.response.status).toBe(504)
  expect(sent.response.headers.get('x-login-egress')).toBe('error')
  expect(sent.body).toBe('{"error":"github_timeout"}')
  expect(sent.events).toMatchObject([
    {outcome: 'github_timeout', status: 504, errorCode: 'TimeoutError'},
  ])
  expect(sent.urls).toHaveLength(1)
})

test.each([
  {method: 'GET', path: '/login/oauth/access_token'},
  {method: 'PUT', path: '/login/oauth/access_token'},
  {method: 'POST', path: '/'},
  {method: 'POST', path: '/login/oauth/access_token/'},
  {method: 'POST', path: '/login/oauth/authorize'},
  {method: 'POST', path: '//example.com/login/oauth/access_token'},
  {method: 'POST', path: '/healthz'},
])('answers 404 to $method $path and does not call GitHub', async ({method, path}) => {
  using server = serveGitHub(answerWithToken)

  const sent = await send({...server, method, path})

  expect(sent.response.status).toBe(404)
  expect(sent.response.headers.get('x-login-egress')).toBe('error')
  expect(sent.body).toBe('')
  expect(sent.urls).toEqual([])
})

test('answers 200 to GET /healthz and does not call GitHub', async () => {
  using server = serveGitHub(answerWithToken)

  const sent = await send({...server, method: 'GET', path: '/healthz'})

  expect(sent.response.status).toBe(200)
  expect(sent.urls).toEqual([])
})

test.each<{path: string; headers: Record<string, string>}>([
  {path: '/login/oauth/access_token?url=https://example.com/', headers: {}},
  {path: '/login/oauth/access_token', headers: {host: 'example.com'}},
  {path: '/login/oauth/access_token', headers: {'x-forwarded-host': 'example.com'}},
  {path: '/x/../login/oauth/access_token#@example.com', headers: {}},
])('calls only the token URL for $path with $headers', async ({path, headers}) => {
  using server = serveGitHub(answerWithToken)

  const sent = await send({...server, path, headers})

  expect(sent.urls).toEqual(['https://github.com/login/oauth/access_token'])
})

test('does not follow a redirect with the form', async () => {
  const paths: string[] = []
  using server = serveGitHub((request) => {
    paths.push(new URL(request.url).pathname)
    return Response.redirect('/elsewhere', 307)
  })

  const sent = await send(server)

  expect(sent.response.status).toBe(307)
  expect(paths).toEqual(['/login/oauth/access_token'])
})

test.each([
  {name: 'a token answer', github: async () => answerWithToken()},
  {name: 'a refused connection', github: refuseConnection},
  {
    name: 'an error that quotes the request',
    github: () => Promise.reject(new Error(`cannot send ${FORM}`)),
  },
])('writes no secret to the log for $name', async ({github}) => {
  const sent = await send({github, headers: {'x-exchange-id': `${CODE} ${CLIENT_SECRET}`}})

  const logged = JSON.stringify(sent.events)
  expect(sent.events).toHaveLength(1)
  expect(logged).not.toContain(CODE)
  expect(logged).not.toContain(CLIENT_SECRET)
  expect(logged).not.toContain(TOKEN)
})
