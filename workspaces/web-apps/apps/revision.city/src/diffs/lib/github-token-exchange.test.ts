import {assert, expect, test, vi} from 'vitest'

import {type EgressBindings, requestGitHubTokenGrant} from './github-token-exchange'

type FetchLike = (...args: Parameters<typeof fetch>) => ReturnType<typeof fetch>
type Answer = () => Response | Promise<Response>

const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token'
const FROM_GITHUB = {'x-login-egress': 'github'}
const FORM = {client_id: 'Iv1.test-client', client_secret: 'shh-secret', code: 'one-time-code'}
const GRANTED = {kind: 'granted', grant: {accessToken: 'ghu_token'}}

const tokenAnswer: Answer = () =>
  Response.json({access_token: 'ghu_token', token_type: 'bearer'}, {headers: FROM_GITHUB})
const refusalAnswer: Answer = () =>
  Response.json({error: 'bad_verification_code'}, {headers: FROM_GITHUB})
const rateLimitAnswer =
  (retryAfter: string): Answer =>
  () =>
    Response.json({}, {status: 429, headers: {...FROM_GITHUB, 'Retry-After': retryAfter}})
const statusAnswer =
  (status: number): Answer =>
  () =>
    new Response('<html>down</html>', {status, headers: FROM_GITHUB})
const throwingAnswer: Answer = () => {
  throw new Error('ProxyError: destination_unavailable')
}

const stubFetch = (answer: Answer) => vi.fn<FetchLike>(async () => answer())

const silenceLogs = () => ({
  success: vi.spyOn(console, 'info').mockImplementation(() => {}),
  failure: vi.spyOn(console, 'error').mockImplementation(() => {}),
})

interface StubRoutesParams {
  fargate: Answer
  gateway: Answer
  direct: Answer
}

const stubRoutes = ({fargate, gateway, direct}: StubRoutesParams) => {
  const fetches = {
    fargate: stubFetch(fargate),
    gateway: stubFetch(gateway),
    direct: stubFetch(direct),
  }
  const egress: EgressBindings = {
    LOGIN_EGRESS: {fetch: fetches.fargate},
    GATEWAY_EGRESS: {fetch: fetches.gateway},
  }
  return {fetches, params: {form: FORM, egress, fetch: fetches.direct}}
}

test('the exchange goes straight to GitHub when the worker has no egress binding', async () => {
  const logs = silenceLogs()
  const direct = stubFetch(tokenAnswer)

  const result = await requestGitHubTokenGrant({form: FORM, egress: {}, fetch: direct})

  expect(result).toMatchObject(GRANTED)
  const [url, init] = direct.mock.calls[0] ?? []
  expect(url).toBe(GITHUB_TOKEN_URL)
  expect(new Headers(init?.headers).has('x-exchange-id')).toBe(false)
  expect(logs.success).toHaveBeenCalledExactlyOnceWith({
    event: 'github auth success',
    step: 'code exchange',
    route: 'direct',
    exchangeId: expect.any(String),
    durationMs: expect.any(Number),
    status: 200,
    outcome: 'granted',
  })
})

test('the exchange asks our own proxy first, with the form and the exchange id of its log line', async () => {
  const logs = silenceLogs()
  const {fetches, params} = stubRoutes({
    fargate: tokenAnswer,
    gateway: tokenAnswer,
    direct: tokenAnswer,
  })

  const result = await requestGitHubTokenGrant(params)

  expect(result).toMatchObject(GRANTED)
  expect(fetches.gateway).not.toHaveBeenCalled()
  expect(fetches.direct).not.toHaveBeenCalled()
  const [url, init] = fetches.fargate.mock.calls[0] ?? []
  expect(url).toBe('http://login-egress/login/oauth/access_token')
  expect(init?.method).toBe('POST')
  assert(init?.body instanceof URLSearchParams)
  expect(Object.fromEntries(init.body)).toEqual(FORM)
  const headers = new Headers(init.headers)
  expect(headers.get('accept')).toBe('application/json')
  expect(headers.get('user-agent')).toBe('revision.city')
  expect(logs.success).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({route: 'fargate', exchangeId: headers.get('x-exchange-id')}),
  )
})

test.each<{name: string; fargate: Answer; logged: object}>([
  {
    name: 'throws',
    fargate: throwingAnswer,
    logged: {error: 'Error: ProxyError: destination_unavailable'},
  },
  {
    name: 'cannot reach GitHub',
    fargate: () =>
      Response.json(
        {error: 'github_unreachable'},
        {status: 502, headers: {'x-login-egress': 'error'}},
      ),
    logged: {status: 502, error: 'github_unreachable'},
  },
  {
    name: 'does not say that GitHub answered',
    fargate: () => Response.json({access_token: 'ghu_other'}),
    logged: {status: 200},
  },
  {name: 'is rate limited', fargate: rateLimitAnswer('300'), logged: {status: 429}},
  {name: 'gets a GitHub server error', fargate: statusAnswer(500), logged: {status: 500}},
  {name: 'gets a block page', fargate: statusAnswer(403), logged: {status: 403}},
])('the exchange takes the Gateway when our own proxy $name', async ({fargate, logged}) => {
  const logs = silenceLogs()
  const {fetches, params} = stubRoutes({fargate, gateway: tokenAnswer, direct: tokenAnswer})

  const result = await requestGitHubTokenGrant(params)

  expect(result).toMatchObject(GRANTED)
  expect(fetches.fargate).toHaveBeenCalledTimes(1)
  expect(fetches.gateway).toHaveBeenCalledExactlyOnceWith(GITHUB_TOKEN_URL, expect.anything())
  expect(fetches.direct).not.toHaveBeenCalled()
  expect(logs.failure).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      event: 'github auth failure',
      route: 'fargate',
      outcome: 'unavailable',
      ...logged,
    }),
  )
  expect(logs.success).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({route: 'gateway'}))
})

test('the exchange goes straight to GitHub when both egress routes fail', async () => {
  const logs = silenceLogs()
  const {params} = stubRoutes({
    fargate: throwingAnswer,
    gateway: rateLimitAnswer('300'),
    direct: tokenAnswer,
  })

  const result = await requestGitHubTokenGrant(params)

  expect(result).toMatchObject(GRANTED)
  const failures = logs.failure.mock.calls.map(([line]) => line)
  expect(failures).toEqual([
    expect.objectContaining({route: 'fargate'}),
    expect.objectContaining({route: 'gateway'}),
  ])
  const exchangeIds = [...failures, logs.success.mock.calls[0]?.[0]].map((line) => line.exchangeId)
  expect(new Set(exchangeIds).size).toBe(1)
})

test('the exchange stops at the first route where GitHub refuses the code', async () => {
  const logs = silenceLogs()
  const {fetches, params} = stubRoutes({
    fargate: refusalAnswer,
    gateway: tokenAnswer,
    direct: tokenAnswer,
  })

  const result = await requestGitHubTokenGrant(params)

  expect(result).toEqual({kind: 'refused'})
  expect(fetches.gateway).not.toHaveBeenCalled()
  expect(fetches.direct).not.toHaveBeenCalled()
  expect(logs.failure).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({outcome: 'refused', error: 'bad_verification_code'}),
  )
})

test('an egress route that does not answer ends after 5 seconds, and the direct route has no limit', async () => {
  const logs = silenceLogs()
  const timeout = vi
    .spyOn(AbortSignal, 'timeout')
    .mockImplementation(() => AbortSignal.abort(new DOMException('too slow', 'TimeoutError')))
  const stalled = vi.fn<FetchLike>(async (_url, init) => {
    init?.signal?.throwIfAborted()
    return tokenAnswer()
  })

  const result = await requestGitHubTokenGrant({
    form: FORM,
    egress: {LOGIN_EGRESS: {fetch: stalled}, GATEWAY_EGRESS: {fetch: stalled}},
    fetch: stalled,
  })

  expect(result).toMatchObject(GRANTED)
  expect(timeout.mock.calls).toEqual([[5000], [5000]])
  expect(logs.failure.mock.calls).toEqual([
    [expect.objectContaining({route: 'fargate', error: 'TimeoutError: too slow'})],
    [expect.objectContaining({route: 'gateway', error: 'TimeoutError: too slow'})],
  ])
  expect(logs.success).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({route: 'direct'}))
})

test('only the direct route tries again after a rate limit, up to 3 times in total', async () => {
  silenceLogs()
  const {fetches, params} = stubRoutes({
    fargate: rateLimitAnswer('60'),
    gateway: rateLimitAnswer('300'),
    direct: rateLimitAnswer('120'),
  })

  const result = await requestGitHubTokenGrant(params)

  expect(result).toEqual({kind: 'unavailable', status: 429, retryAfterSeconds: 300})
  expect(fetches.fargate).toHaveBeenCalledTimes(1)
  expect(fetches.gateway).toHaveBeenCalledTimes(1)
  expect(fetches.direct).toHaveBeenCalledTimes(3)
})

test.each<{name: string; answers: StubRoutesParams; expected: object}>([
  {
    name: 'a rate limit on an earlier route',
    answers: {
      fargate: rateLimitAnswer('300'),
      gateway: throwingAnswer,
      direct: statusAnswer(502),
    },
    expected: {kind: 'unavailable', status: 429, retryAfterSeconds: 300},
  },
  {
    name: 'a rate limit without a Retry-After in seconds',
    answers: {
      fargate: throwingAnswer,
      gateway: throwingAnswer,
      direct: rateLimitAnswer('soon'),
    },
    expected: {kind: 'unavailable', status: 429, retryAfterSeconds: undefined},
  },
  {
    name: 'the last status when no route is rate limited',
    answers: {
      fargate: statusAnswer(500),
      gateway: statusAnswer(503),
      direct: throwingAnswer,
    },
    expected: {kind: 'unavailable', status: 503, retryAfterSeconds: undefined},
  },
])('when every route fails, the result has $name', async ({answers, expected}) => {
  silenceLogs()
  const {params} = stubRoutes(answers)

  const result = await requestGitHubTokenGrant(params)

  expect(result).toEqual(expected)
})

test('a rate limit that our proxy does not mark as from GitHub does not count as one', async () => {
  silenceLogs()
  const {params} = stubRoutes({
    fargate: () => new Response('', {status: 429, headers: {'Retry-After': '300'}}),
    gateway: throwingAnswer,
    direct: throwingAnswer,
  })

  const result = await requestGitHubTokenGrant(params)

  expect(result).toEqual({kind: 'unavailable', status: undefined, retryAfterSeconds: undefined})
})

test('the grant keeps the expiry of the token', async () => {
  silenceLogs()
  const before = Date.now()

  const result = await requestGitHubTokenGrant({
    form: FORM,
    egress: {},
    fetch: stubFetch(() => Response.json({access_token: 'ghu_token', expires_in: 28_800})),
  })

  assert(result.kind === 'granted')
  expect(result.grant.accessTokenExpiresAt?.getTime()).toBeGreaterThanOrEqual(before + 28_800_000)
})

test('no log line holds the code, the client secret or a token', async () => {
  const logs = silenceLogs()
  const {params} = stubRoutes({
    fargate: () => Response.json({access_token: 'ghu_token'}),
    gateway: () => new Response('access_token=ghu_token&token_type=bearer'),
    direct: tokenAnswer,
  })

  await requestGitHubTokenGrant(params)

  const lines = JSON.stringify([...logs.failure.mock.calls, ...logs.success.mock.calls])
  expect(logs.failure).toHaveBeenCalledTimes(2)
  expect(logs.success).toHaveBeenCalledTimes(1)
  expect(lines).not.toContain(FORM.code)
  expect(lines).not.toContain(FORM.client_secret)
  expect(lines).not.toContain('ghu_token')
})
