import {expect, test, vi} from 'vitest'

import {handleDiffRequest} from './diff-endpoint'
import type {ResponseCache} from './github-app-budget'
import {encodeCookiePayload} from './github-auth'

type FetchLike = (...args: Parameters<typeof fetch>) => ReturnType<typeof fetch>

const CREDENTIALS = {clientId: 'client-id', clientSecret: 'client-secret'}
const APP_TOKEN = async () => 'ghs_app'
const APP_AUTH = 'Bearer ghs_app'
const TOKEN = 'ghu_token'
const VISITOR_AUTH = `Bearer ${TOKEN}`
const JSON_MEDIA_TYPE = 'application/vnd.github+json'
const DIFF_MEDIA_TYPE = 'application/vnd.github.diff'
const DIFF =
  'diff --git a/README.md b/README.md\n--- a/README.md\n+++ b/README.md\n@@ -1 +1 @@\n-old\n+new\n'
const PULL_SOURCE_URL = 'https://github.com/acme/widgets/pull/7'
const PUBLIC_PULL_URL = 'https://github.com/acme/widgets/pull/7.diff'
const RAW_PULL_URL = 'https://patch-diff.githubusercontent.com/raw/acme/widgets/pull/7.diff'
const PULL_API_URL = 'https://api.github.com/repos/acme/widgets/pulls/7'
const COMPARE_API_URL = 'https://api.github.com/repos/acme/widgets/compare/base000...head000'
const PUBLIC_COMMIT_URL = 'https://github.com/acme/widgets/commit/83fea5e.diff'
const COMMIT_API_URL = 'https://api.github.com/repos/acme/widgets/commits/83fea5e'
const TANGLED_PATCH_URL = 'https://tangled.org/acme/widgets/pulls/7.patch'
const GITHUB_USER_URL = 'https://api.github.com/user'
const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token'
const CODEBERG_PULL_API_URL = 'https://codeberg.org/api/v1/repos/acme/widgets/pulls/7.diff'
const REJECTED_KEY = 'https://revision.city/.cache/github/credentials-rejected'
const RATE_LIMITED_KEY = 'https://revision.city/.cache/github/rate-limited'
const RESERVED_KEY = 'https://revision.city/.cache/github/budget-reserved'
const SESSION_COOKIE = `diffs-github-auth=${encodeCookiePayload({accessToken: TOKEN, login: 'reviewer'})}`

interface UpstreamCall {
  url: string
  authorization: string | null
  accept: string | null
}

type UpstreamAnswer = (call: UpstreamCall) => Response

// Answers each upstream URL from a script and records what was asked, so a test
// can assert both the route the endpoint took and the identity it presented.
const stubUpstream = (answers: Record<string, UpstreamAnswer>) => {
  const calls: UpstreamCall[] = []
  const fetchImpl = vi.fn<FetchLike>(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const headers = new Headers(init?.headers)
    const call = {url, authorization: headers.get('authorization'), accept: headers.get('accept')}
    calls.push(call)
    const answer = answers[url]
    if (answer === undefined) {
      throw new Error(`Unexpected fetch: ${url}`)
    }
    return answer(call)
  })
  return {calls, fetchImpl}
}

const diffAnswer = (contentType = 'text/plain; charset=utf-8') =>
  new Response(DIFF, {headers: {'Content-Type': contentType}})

const failureAnswer = (status: number, init: {statusText?: string; headers?: HeadersInit} = {}) =>
  new Response(null, {status, statusText: init.statusText ?? '', headers: init.headers})

const pullMetadataAnswer = () =>
  Response.json({
    base: {sha: 'base000', repo: {full_name: 'acme/widgets'}},
    head: {sha: 'head000', repo: {full_name: 'acme/widgets'}},
  })

const diffRequest = (search: string, cookie?: string) =>
  new Request(`https://revision.city/api/diffs/diff?${search}`, {
    headers: cookie === undefined ? {} : {cookie},
  })

// Each failed attempt is logged; the spy keeps that out of the test output and
// lets a test read what was logged. Restored by the test that took it.
const spyOnWarnings = () => vi.spyOn(console, 'warn').mockImplementation(() => undefined)

// The Workers cache hands back a fresh Response per match, so the double
// clones what it stored rather than sharing one consumed body.
const fakeCache = () => {
  const entries = new Map<string, Response>()
  const cache: ResponseCache = {
    match: async (key) => entries.get(key.url)?.clone(),
    put: async (key, response) => {
      entries.set(key.url, response)
    },
  }
  return {cache, entries}
}

const maxAge = (entries: Map<string, Response>, key: string) =>
  entries.get(key)?.headers.get('Cache-Control')

// The endpoint's JSON error body, read without trusting its shape.
const readError = async (response: Response): Promise<{message: string; remedy: unknown}> => {
  const body: unknown = await response.json()
  if (typeof body !== 'object' || body === null || !('message' in body)) {
    throw new Error('Expected a JSON error body.')
  }
  return {message: String(body.message), remedy: 'remedy' in body ? body.remedy : undefined}
}

test.each([
  {name: 'a GitHub path', search: 'path=/acme/widgets/pull/7', publicURL: PUBLIC_PULL_URL},
  {
    name: 'a patch-diff URL',
    search: `url=${encodeURIComponent(RAW_PULL_URL)}`,
    publicURL: RAW_PULL_URL,
  },
])(
  'a signed-out pull request from $name falls back to the API as the app when the public route fails',
  async ({search, publicURL}) => {
    const warn = spyOnWarnings()
    const upstream = stubUpstream({
      [publicURL]: () => failureAnswer(503, {statusText: 'Service Unavailable'}),
      [PULL_API_URL]: () => pullMetadataAnswer(),
      [COMPARE_API_URL]: () => diffAnswer(`${DIFF_MEDIA_TYPE}; charset=utf-8`),
    })

    const response = await handleDiffRequest(diffRequest(search), {
      credentials: CREDENTIALS,
      appToken: APP_TOKEN,
      fetch: upstream.fetchImpl,
    })

    expect(response.status).toBe(200)
    expect(await response.text()).toBe(DIFF)
    expect(response.headers.get('X-Patch-Source')).toBe(PULL_SOURCE_URL)
    expect(upstream.calls).toEqual([
      {url: publicURL, authorization: null, accept: null},
      {url: PULL_API_URL, authorization: APP_AUTH, accept: JSON_MEDIA_TYPE},
      {url: COMPARE_API_URL, authorization: APP_AUTH, accept: DIFF_MEDIA_TYPE},
    ])
    warn.mockRestore()
  },
)

const CHUNK = new TextEncoder().encode(DIFF)
const EMPTY_CHUNK = new Uint8Array(0)
const UPSTREAM_FAILURE = new Error('connection reset')

interface ScriptedBodyParams {
  chunks: Uint8Array[]
  failAfterChunks?: boolean
  failCancel?: boolean
}

// An upstream diff body that gives one scripted chunk per pull and records how
// often it was pulled and why it was cancelled.
const scriptedBody = ({
  chunks,
  failAfterChunks = false,
  failCancel = false,
}: ScriptedBodyParams) => {
  const record = {pulls: 0, cancelReason: undefined as unknown}
  const queue = [...chunks]
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        record.pulls += 1
        const next = queue.shift()
        if (next !== undefined) {
          controller.enqueue(next)
        } else if (failAfterChunks) {
          controller.error(UPSTREAM_FAILURE)
        } else {
          controller.close()
        }
      },
      cancel(reason) {
        record.cancelReason = reason
        if (failCancel) {
          throw UPSTREAM_FAILURE
        }
      },
    },
    {highWaterMark: 0},
  )
  return {body, record}
}

const streamDiff = async (body: ReadableStream<Uint8Array>) => {
  const upstream = stubUpstream({
    [PUBLIC_PULL_URL]: () => new Response(body, {headers: {'Content-Type': 'text/plain'}}),
  })
  const response = await handleDiffRequest(diffRequest('path=/acme/widgets/pull/7'), {
    credentials: CREDENTIALS,
    appToken: APP_TOKEN,
    fetch: upstream.fetchImpl,
  })
  expect(response.status).toBe(200)
  if (response.body === null) {
    throw new Error('Expected a streamed diff body.')
  }
  return response.body
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 10))

test('a diff stream reads GitHub no faster than the client reads', async () => {
  const {body, record} = scriptedBody({chunks: Array.from({length: 200}, () => CHUNK)})

  await streamDiff(body)
  await settle()

  expect(record.pulls).toBeLessThanOrEqual(3)
})

test('a diff stream gives the client every upstream byte and skips empty chunks', async () => {
  const {body} = scriptedBody({chunks: [EMPTY_CHUNK, CHUNK, EMPTY_CHUNK, EMPTY_CHUNK, CHUNK]})

  const text = await new Response(await streamDiff(body)).text()

  expect(text).toBe(DIFF + DIFF)
})

test.each([
  {name: 'is empty', chunks: [], failAfterChunks: false, error: 'GitHub returned an empty diff.'},
  {
    name: 'has only empty chunks',
    chunks: [EMPTY_CHUNK],
    failAfterChunks: false,
    error: 'GitHub returned an empty diff.',
  },
  {name: 'fails mid-read', chunks: [CHUNK], failAfterChunks: true, error: UPSTREAM_FAILURE.message},
])(
  'a diff stream errors when the upstream body $name',
  async ({chunks, failAfterChunks, error}) => {
    const {body} = scriptedBody({chunks, failAfterChunks})

    const text = new Response(await streamDiff(body)).text()

    await expect(text).rejects.toThrow(error)
  },
)

test.each([
  {name: 'cancels the upstream body', failCancel: false},
  {name: 'still settles when the upstream cancel fails', failCancel: true},
])('a client cancel of a diff stream $name', async ({failCancel}) => {
  const {body, record} = scriptedBody({chunks: [CHUNK, CHUNK], failCancel})
  const reason = new Error('client left')

  await (await streamDiff(body)).cancel(reason)

  expect(record.cancelReason).toBe(reason)
})

test('a signed-out commit falls back to the commit diff API as the app', async () => {
  const warn = spyOnWarnings()
  const upstream = stubUpstream({
    [PUBLIC_COMMIT_URL]: () => failureAnswer(502),
    [COMMIT_API_URL]: () => diffAnswer(`${DIFF_MEDIA_TYPE}; charset=utf-8`),
  })

  const response = await handleDiffRequest(diffRequest('path=/acme/widgets/commit/83fea5e'), {
    credentials: CREDENTIALS,
    appToken: APP_TOKEN,
    fetch: upstream.fetchImpl,
  })

  expect(response.status).toBe(200)
  expect(await response.text()).toBe(DIFF)
  expect(upstream.calls).toEqual([
    {url: PUBLIC_COMMIT_URL, authorization: null, accept: null},
    {url: COMMIT_API_URL, authorization: APP_AUTH, accept: DIFF_MEDIA_TYPE},
  ])
  warn.mockRestore()
})

test('a commit opened from the pull request changes tab is fetched as that commit', async () => {
  const upstream = stubUpstream({[PUBLIC_COMMIT_URL]: () => diffAnswer()})

  const response = await handleDiffRequest(
    diffRequest('path=/acme/widgets/pull/7/changes/83fea5e'),
    {credentials: CREDENTIALS, appToken: APP_TOKEN, fetch: upstream.fetchImpl},
  )

  expect(response.status).toBe(200)
  expect(await response.text()).toBe(DIFF)
  expect(upstream.calls).toEqual([{url: PUBLIC_COMMIT_URL, authorization: null, accept: null}])
})

test('a signed-out 404 spends nothing on the app token and asks for a sign-in', async () => {
  const warn = spyOnWarnings()
  const upstream = stubUpstream({[PUBLIC_PULL_URL]: () => failureAnswer(404)})

  const response = await handleDiffRequest(diffRequest('path=/acme/widgets/pull/7'), {
    credentials: CREDENTIALS,
    appToken: APP_TOKEN,
    fetch: upstream.fetchImpl,
  })

  expect(response.status).toBe(404)
  const body = await readError(response)
  expect(body.remedy).toEqual({kind: 'sign-in'})
  expect(body.message).toContain('acme/widgets')
  expect(upstream.calls).toHaveLength(1)
  warn.mockRestore()
})

const COMPARE_PATH = '/acme/widgets/compare/main...fix/'
const ISSUE_REF = '123'
const ESCAPED_COMPARE_URL = `https://github.com${COMPARE_PATH}%23${ISSUE_REF}.diff`

test.each([
  {name: 'a raw', ref: `#${ISSUE_REF}`},
  {name: 'an escaped', ref: `%23${ISSUE_REF}`},
])('a compare ref with $name `#` fetches the whole ref from github.com', async ({ref}) => {
  const upstream = stubUpstream({[ESCAPED_COMPARE_URL]: () => diffAnswer()})

  const response = await handleDiffRequest(
    diffRequest(`path=${encodeURIComponent(`${COMPARE_PATH}${ref}`)}`),
    {fetch: upstream.fetchImpl},
  )

  expect(response.status).toBe(200)
  expect(upstream.calls.map((call) => call.url)).toEqual([ESCAPED_COMPARE_URL])
})

test('a compare ref with non-ASCII characters is fetched and named with an ASCII source', async () => {
  const ref = '\u6a5f'
  const escapedRef = encodeURIComponent(ref)
  const patchURL = `https://github.com${COMPARE_PATH}${escapedRef}.diff`
  const upstream = stubUpstream({[patchURL]: () => diffAnswer()})

  const response = await handleDiffRequest(
    diffRequest(`path=${encodeURIComponent(`${COMPARE_PATH}${ref}`)}`),
    {fetch: upstream.fetchImpl},
  )

  expect(response.status).toBe(200)
  expect(response.headers.get('X-Patch-Source')).toBe(
    `https://github.com${COMPARE_PATH}${escapedRef}`,
  )
  expect(upstream.calls.map((call) => call.url)).toEqual([patchURL])
})

test.each([
  {name: 'path', search: `path=${encodeURIComponent('/acme/widgets/pull/7\n8')}`},
  {name: 'URL', search: `url=${encodeURIComponent('https://github.com/acme/widgets/pull/7\t8')}`},
])('a GitHub $name with a tab or line break is rejected without a fetch', async ({search}) => {
  const upstream = stubUpstream({})

  const response = await handleDiffRequest(diffRequest(search), {fetch: upstream.fetchImpl})

  expect(response.status).toBe(400)
  expect(upstream.calls).toHaveLength(0)
})

test.each([
  {status: 503, statusText: 'Service Unavailable', expected: '503 Service Unavailable'},
  {status: 500, statusText: '', expected: 'with 500.'},
  {status: 429, statusText: 'Too Many Requests', expected: '429 Too Many Requests'},
])(
  'a signed-out $status with no fallback configured offers the sign-in',
  async ({status, statusText, expected}) => {
    const warn = spyOnWarnings()
    const upstream = stubUpstream({[PUBLIC_PULL_URL]: () => failureAnswer(status, {statusText})})

    const response = await handleDiffRequest(diffRequest('path=/acme/widgets/pull/7'), {
      fetch: upstream.fetchImpl,
    })

    expect(response.status).toBe(status)
    const body = await readError(response)
    expect(body.remedy).toEqual({kind: 'sign-in'})
    expect(body.message).toContain(expected)
    expect(body.message).toContain('Signing in with GitHub')
    expect(response.headers.get('X-Patch-Source')).toBe(PULL_SOURCE_URL)
    expect(upstream.calls).toHaveLength(1)
    warn.mockRestore()
  },
)

test('a signed-out diff both routes turn away reports the last status, the sign-in, and one log line per attempt', async () => {
  const warn = spyOnWarnings()
  const upstream = stubUpstream({
    [PUBLIC_PULL_URL]: () => failureAnswer(503),
    [PULL_API_URL]: () =>
      failureAnswer(429, {headers: {'retry-after': '30', 'x-ratelimit-remaining': '0'}}),
  })

  const response = await handleDiffRequest(diffRequest('path=/acme/widgets/pull/7'), {
    credentials: CREDENTIALS,
    appToken: APP_TOKEN,
    fetch: upstream.fetchImpl,
  })

  expect(response.status).toBe(429)
  expect((await readError(response)).remedy).toEqual({kind: 'sign-in'})
  expect(warn.mock.calls).toEqual([
    [
      'diff upstream attempt failed',
      expect.objectContaining({
        target: 'public github.com diff URL',
        url: PUBLIC_PULL_URL,
        source: PULL_SOURCE_URL,
        signedIn: false,
        status: 503,
      }),
    ],
    [
      'diff upstream attempt failed',
      expect.objectContaining({
        target: 'app-authenticated pull metadata',
        url: PULL_API_URL,
        status: 429,
        retryAfter: '30',
        rateLimitRemaining: '0',
      }),
    ],
  ])
  warn.mockRestore()
})

test('a signed-out network failure is logged with its error and the fallback still runs', async () => {
  const warn = spyOnWarnings()
  const upstream = stubUpstream({
    [PULL_API_URL]: () => pullMetadataAnswer(),
    [COMPARE_API_URL]: () => diffAnswer(`${DIFF_MEDIA_TYPE}; charset=utf-8`),
  })

  const response = await handleDiffRequest(diffRequest('path=/acme/widgets/pull/7'), {
    credentials: CREDENTIALS,
    appToken: APP_TOKEN,
    fetch: upstream.fetchImpl,
  })

  expect(response.status).toBe(200)
  expect(warn).toHaveBeenCalledWith(
    'diff upstream attempt failed',
    expect.objectContaining({
      target: 'public github.com diff URL',
      error: `Unexpected fetch: ${PUBLIC_PULL_URL}`,
    }),
  )
  warn.mockRestore()
})

test('a non-GitHub patch that fails gets no sign-in, since signing in cannot reach it', async () => {
  const warn = spyOnWarnings()
  const upstream = stubUpstream({[TANGLED_PATCH_URL]: () => failureAnswer(503)})

  const response = await handleDiffRequest(
    diffRequest('path=/acme/widgets/pulls/7&domain=tangled.org'),
    {credentials: CREDENTIALS, appToken: APP_TOKEN, fetch: upstream.fetchImpl},
  )

  expect(response.status).toBe(503)
  const body = await readError(response)
  expect(body.remedy).toBeUndefined()
  expect(body.message).toBe('Failed to fetch patch from upstream: 503.')
  expect(upstream.calls).toHaveLength(1)
  warn.mockRestore()
})

test.each([
  {name: 'a live token', userAnswer: () => Response.json({login: 'reviewer'})},
  {name: 'a revoked token', userAnswer: () => failureAnswer(401)},
])(
  'a signed-in visitor with $name whose tangled.org patch fails gets the upstream error and no GitHub call',
  async ({userAnswer}) => {
    const warn = spyOnWarnings()
    const upstream = stubUpstream({
      [TANGLED_PATCH_URL]: () => failureAnswer(404),
      [GITHUB_USER_URL]: userAnswer,
    })

    const response = await handleDiffRequest(
      diffRequest('path=/acme/widgets/pulls/7&domain=tangled.org', SESSION_COOKIE),
      {credentials: CREDENTIALS, appToken: APP_TOKEN, fetch: upstream.fetchImpl},
    )

    expect(response.status).toBe(404)
    const body = await readError(response)
    expect(body.remedy).toBeUndefined()
    expect(body.message).toBe('Failed to fetch patch from upstream: 404.')
    expect(upstream.calls.map((call) => call.url)).toEqual([TANGLED_PATCH_URL])
    expect(response.headers.get('X-Patch-Source')).toBe(TANGLED_PATCH_URL)
    warn.mockRestore()
  },
)

test.each([
  {name: 'a domain and path', search: 'path=/acme/widgets/pulls/7/files&domain=codeberg.org'},
  {
    name: 'a full URL',
    search: `url=${encodeURIComponent('https://codeberg.org/acme/widgets/pulls/7')}`,
  },
])(
  'a Codeberg pull request from $name is fetched from the Codeberg API with no credentials',
  async ({search}) => {
    const upstream = stubUpstream({[CODEBERG_PULL_API_URL]: () => diffAnswer()})

    const response = await handleDiffRequest(diffRequest(search, SESSION_COOKIE), {
      credentials: CREDENTIALS,
      appToken: APP_TOKEN,
      fetch: upstream.fetchImpl,
    })

    expect(response.status).toBe(200)
    expect(await response.text()).toBe(DIFF)
    expect(upstream.calls).toEqual([
      {url: CODEBERG_PULL_API_URL, authorization: null, accept: null},
    ])
  },
)

test('a Codeberg path that is not a diff is rejected without a fetch', async () => {
  const upstream = stubUpstream({})

  const response = await handleDiffRequest(
    diffRequest('path=/acme/widgets/issues/7&domain=codeberg.org'),
    {credentials: CREDENTIALS, appToken: APP_TOKEN, fetch: upstream.fetchImpl},
  )

  expect(response.status).toBe(400)
  expect(upstream.calls).toHaveLength(0)
})

const GITHUB_HOST = 'github.com'
const TANGLED_HOST = 'tangled.org'
const PULL_PATH = '/acme/widgets/pull/7'
const TANGLED_PULL_PATH = '/acme/widgets/pulls/7'
const ALLOWED_HOSTS = new Set([
  GITHUB_HOST,
  'api.github.com',
  'patch-diff.githubusercontent.com',
  TANGLED_HOST,
  'codeberg.org',
])

const urlSearch = (url: string) => `url=${encodeURIComponent(url)}`
const domainSearch = (domain: string) =>
  `path=${TANGLED_PULL_PATH}&domain=${encodeURIComponent(domain)}`

test.each([
  {name: 'an unknown host', search: urlSearch(`https://example.com${PULL_PATH}`)},
  {name: 'plain http', search: urlSearch(`http://${GITHUB_HOST}${PULL_PATH}`)},
  {name: 'a port', search: urlSearch(`https://${GITHUB_HOST}:8443${PULL_PATH}`)},
  {name: 'a user name', search: urlSearch(`https://reviewer@${GITHUB_HOST}${PULL_PATH}`)},
  {name: 'a password', search: urlSearch(`https://:password@${GITHUB_HOST}${PULL_PATH}`)},
  {name: 'a look-alike suffix host', search: urlSearch(`https://other-${GITHUB_HOST}${PULL_PATH}`)},
  {
    name: 'a look-alike prefix host',
    search: urlSearch(`https://${GITHUB_HOST}.example.org${PULL_PATH}`),
  },
  {name: 'a trailing-dot host', search: urlSearch(`https://${GITHUB_HOST}.${PULL_PATH}`)},
  {name: 'an off-pattern raw diff path', search: urlSearch(`${RAW_PULL_URL}/more`)},
  {
    name: 'a look-alike Tangled URL',
    search: urlSearch(`https://other-${TANGLED_HOST}${TANGLED_PULL_PATH}`),
  },
  {name: 'an unknown domain', search: domainSearch('example.com')},
  {name: 'a look-alike suffix domain', search: domainSearch(`other-${TANGLED_HOST}`)},
  {name: 'a look-alike prefix domain', search: domainSearch(`${TANGLED_HOST}.example.org`)},
  {name: 'a domain with a user name', search: domainSearch(`${TANGLED_HOST}@example.org`)},
  {name: 'a relative path', search: `path=${PULL_PATH.slice(1)}`},
  {name: 'the root path', search: 'path=/'},
  {name: 'a path of only slashes', search: 'path=///'},
  {name: 'no path or URL', search: ''},
])('$name is rejected without a fetch', async ({search}) => {
  const upstream = stubUpstream({})

  const response = await handleDiffRequest(diffRequest(search), {
    credentials: CREDENTIALS,
    appToken: APP_TOKEN,
    fetch: upstream.fetchImpl,
  })

  expect(response.status).toBe(400)
  expect(upstream.calls).toHaveLength(0)
})

test.each([
  {name: 'a path that starts with two slashes', search: `path=//example.com${PULL_PATH}`},
  {name: 'a backslash path', search: `path=${encodeURIComponent(`/\\example.com${PULL_PATH}`)}`},
  {name: 'a Tangled domain with a port', search: domainSearch(`${TANGLED_HOST}:8443`)},
])('$name is fetched from an allowed host only', async ({search}) => {
  const fetchedURLs: URL[] = []
  const fetchImpl: FetchLike = async (input) => {
    fetchedURLs.push(new URL(input instanceof Request ? input.url : input))
    return diffAnswer()
  }

  await handleDiffRequest(diffRequest(search), {
    credentials: CREDENTIALS,
    appToken: APP_TOKEN,
    fetch: fetchImpl,
  })

  expect(fetchedURLs).not.toHaveLength(0)
  for (const {hostname, port, protocol} of fetchedURLs) {
    expect({allowed: ALLOWED_HOSTS.has(hostname), port, protocol}).toEqual({
      allowed: true,
      port: '',
      protocol: 'https:',
    })
  }
})

test.each<{name: string; headers: Record<string, string>; status: number; message: string}>([
  {
    name: 'a body that is not a diff',
    headers: {'Content-Type': 'text/html'},
    status: 415,
    message: 'GitHub did not return a diff for this URL.',
  },
  {
    name: 'an empty diff',
    headers: {'Content-Type': 'text/plain', 'Content-Length': '0'},
    status: 422,
    message: 'GitHub returned an empty diff.',
  },
])('$name from the upstream answers $status', async ({headers, status, message}) => {
  const warn = spyOnWarnings()
  const upstream = stubUpstream({[PUBLIC_PULL_URL]: () => new Response('', {headers})})

  const response = await handleDiffRequest(diffRequest(`path=${PULL_PATH}`), {
    fetch: upstream.fetchImpl,
  })

  expect(response.status).toBe(status)
  expect((await readError(response)).message).toBe(message)
  expect(upstream.calls).toHaveLength(1)
  warn.mockRestore()
})

test('a Codeberg diff that fails names the Codeberg page and offers no GitHub sign-in', async () => {
  const warn = spyOnWarnings()
  const upstream = stubUpstream({[CODEBERG_PULL_API_URL]: () => failureAnswer(404)})

  const response = await handleDiffRequest(
    diffRequest('path=/acme/widgets/pulls/7&domain=codeberg.org'),
    {credentials: CREDENTIALS, appToken: APP_TOKEN, fetch: upstream.fetchImpl},
  )

  expect(response.status).toBe(404)
  const body = await readError(response)
  expect(body.remedy).toBeUndefined()
  expect(body.message).toBe('Failed to fetch patch from public codeberg.org pull diff: 404.')
  expect(response.headers.get('X-Patch-Source')).toBe('https://codeberg.org/acme/widgets/pulls/7')
  warn.mockRestore()
})

test('a Codeberg diff that fails for a signed-in visitor asks GitHub nothing about the sign-in', async () => {
  const warn = spyOnWarnings()
  const upstream = stubUpstream({[CODEBERG_PULL_API_URL]: () => failureAnswer(404)})

  const response = await handleDiffRequest(
    diffRequest('path=/acme/widgets/pulls/7&domain=codeberg.org', SESSION_COOKIE),
    {credentials: CREDENTIALS, appToken: APP_TOKEN, fetch: upstream.fetchImpl},
  )

  expect(response.status).toBe(404)
  const body = await readError(response)
  expect(body.remedy).toBeUndefined()
  expect(body.message).toBe('Failed to fetch patch from public codeberg.org pull diff: 404.')
  expect(upstream.calls).toEqual([{url: CODEBERG_PULL_API_URL, authorization: null, accept: null}])
  warn.mockRestore()
})

test('a signed-in diff retries github.com with the visitor token before the API, and never as the app', async () => {
  const warn = spyOnWarnings()
  const upstream = stubUpstream({
    [PUBLIC_PULL_URL]: (call) =>
      call.authorization === VISITOR_AUTH ? diffAnswer() : failureAnswer(503),
  })

  const response = await handleDiffRequest(
    diffRequest('path=/acme/widgets/pull/7', SESSION_COOKIE),
    {
      credentials: CREDENTIALS,
      appToken: APP_TOKEN,
      fetch: upstream.fetchImpl,
    },
  )

  expect(response.status).toBe(200)
  expect(await response.text()).toBe(DIFF)
  expect(upstream.calls).toEqual([
    {url: PUBLIC_PULL_URL, authorization: null, accept: null},
    {url: PUBLIC_PULL_URL, authorization: VISITOR_AUTH, accept: null},
  ])
  warn.mockRestore()
})

test('a signed-in diff sends the refreshed token and hands the browser the new session cookie', async () => {
  const warn = spyOnWarnings()
  const expiredCookie = `diffs-github-auth=${encodeCookiePayload({
    accessToken: 'ghu_old',
    accessTokenExpiresAt: 0,
    refreshToken: 'ghr_refresh',
    login: 'reviewer',
  })}`
  const upstream = stubUpstream({
    [GITHUB_TOKEN_URL]: () => Response.json({access_token: 'ghu_new', expires_in: 28_800}),
    [PUBLIC_PULL_URL]: (call) =>
      call.authorization === 'Bearer ghu_new' ? diffAnswer() : failureAnswer(503),
  })

  const response = await handleDiffRequest(
    diffRequest('path=/acme/widgets/pull/7', expiredCookie),
    {credentials: CREDENTIALS, appToken: APP_TOKEN, fetch: upstream.fetchImpl},
  )

  expect(response.status).toBe(200)
  expect(upstream.calls.map((call) => call.authorization)).toEqual([null, null, 'Bearer ghu_new'])
  const [sessionCookie] = response.headers.getSetCookie()
  expect(sessionCookie).toMatch(/^diffs-github-auth=/)
  expect(sessionCookie).toContain('ghu_new')
  warn.mockRestore()
})

test('a signed-in 404 still reaches the API as the visitor, whose token can see a private repository', async () => {
  const warn = spyOnWarnings()
  const upstream = stubUpstream({
    [PUBLIC_PULL_URL]: () => failureAnswer(404),
    [PULL_API_URL]: () => pullMetadataAnswer(),
    [COMPARE_API_URL]: () => diffAnswer(`${DIFF_MEDIA_TYPE}; charset=utf-8`),
  })

  const response = await handleDiffRequest(
    diffRequest('path=/acme/widgets/pull/7', SESSION_COOKIE),
    {
      credentials: CREDENTIALS,
      appToken: APP_TOKEN,
      fetch: upstream.fetchImpl,
    },
  )

  expect(response.status).toBe(200)
  expect(upstream.calls.map((call) => [call.url, call.authorization])).toEqual([
    [PUBLIC_PULL_URL, null],
    [PUBLIC_PULL_URL, VISITOR_AUTH],
    [PULL_API_URL, VISITOR_AUTH],
    [COMPARE_API_URL, VISITOR_AUTH],
  ])
  warn.mockRestore()
})

test.each([
  {key: RATE_LIMITED_KEY, hold: 'rate-limited'},
  {key: REJECTED_KEY, hold: 'credentials-rejected'},
  {key: RESERVED_KEY, hold: 'reserved'},
])(
  'a signed-out diff leaves the app token alone while the edge remembers $hold',
  async ({key, hold}) => {
    const warn = spyOnWarnings()
    const {cache, entries} = fakeCache()
    entries.set(key, Response.json({marked: true}))
    const upstream = stubUpstream({[PUBLIC_PULL_URL]: () => failureAnswer(503)})

    const response = await handleDiffRequest(diffRequest('path=/acme/widgets/pull/7'), {
      cache,
      credentials: CREDENTIALS,
      appToken: APP_TOKEN,
      fetch: upstream.fetchImpl,
    })

    expect(response.status).toBe(503)
    expect((await readError(response)).remedy).toEqual({kind: 'sign-in'})
    expect(upstream.calls).toHaveLength(1)
    expect(warn).toHaveBeenCalledWith(
      'diff app fallback withheld',
      expect.objectContaining({target: 'app-authenticated pull metadata', hold}),
    )
    warn.mockRestore()
  },
)

test('a signed-out diff skips the API when GitHub gives the app no token', async () => {
  const warn = spyOnWarnings()
  const upstream = stubUpstream({[PUBLIC_PULL_URL]: () => failureAnswer(503)})

  const response = await handleDiffRequest(diffRequest('path=/acme/widgets/pull/7'), {
    credentials: CREDENTIALS,
    appToken: async () => undefined,
    fetch: upstream.fetchImpl,
  })

  expect(response.status).toBe(503)
  expect(upstream.calls).toHaveLength(1)
  expect(warn).toHaveBeenCalledWith(
    'diff app fallback withheld',
    expect.objectContaining({target: 'app-authenticated pull metadata', hold: 'no-token'}),
  )
  warn.mockRestore()
})

test('remembers GitHub rejecting the app token, so the next signed-out diff does not offer them', async () => {
  const warn = spyOnWarnings()
  const {cache, entries} = fakeCache()
  const upstream = stubUpstream({
    [PUBLIC_PULL_URL]: () => failureAnswer(503),
    [PULL_API_URL]: () => failureAnswer(401),
  })
  const options = {cache, credentials: CREDENTIALS, appToken: APP_TOKEN, fetch: upstream.fetchImpl}

  const first = await handleDiffRequest(diffRequest('path=/acme/widgets/pull/7'), options)
  const second = await handleDiffRequest(diffRequest('path=/acme/widgets/pull/7'), options)

  expect(first.status).toBe(401)
  expect(second.status).toBe(503)
  expect(upstream.calls.map((call) => call.url)).toEqual([
    PUBLIC_PULL_URL,
    PULL_API_URL,
    PUBLIC_PULL_URL,
  ])
  expect(maxAge(entries, REJECTED_KEY)).toBe('public, max-age=3600')
  warn.mockRestore()
})

test('stays off the API until the reset once GitHub says the app budget is spent', async () => {
  const warn = spyOnWarnings()
  const {cache, entries} = fakeCache()
  const upstream = stubUpstream({
    [PUBLIC_PULL_URL]: () => failureAnswer(503),
    [PULL_API_URL]: () => failureAnswer(429, {headers: {'retry-after': '30'}}),
  })
  const options = {cache, credentials: CREDENTIALS, appToken: APP_TOKEN, fetch: upstream.fetchImpl}

  const first = await handleDiffRequest(diffRequest('path=/acme/widgets/pull/7'), options)
  const second = await handleDiffRequest(diffRequest('path=/acme/widgets/pull/7'), options)

  expect(first.status).toBe(429)
  expect(second.status).toBe(503)
  expect(upstream.calls.map((call) => call.url)).toEqual([
    PUBLIC_PULL_URL,
    PULL_API_URL,
    PUBLIC_PULL_URL,
  ])
  expect(maxAge(entries, RATE_LIMITED_KEY)).toBe('public, max-age=30')
  warn.mockRestore()
})

// The fallback that got through still reports what is left, and stands down
// under the reserve until the reset, leaving the rest of the hour to the cards.
test('stands down under the reserve after a fallback that succeeded reports a low count', async () => {
  const warn = spyOnWarnings()
  const {cache, entries} = fakeCache()
  const now = 1_790_000_000_000
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
  try {
    const upstream = stubUpstream({
      [PUBLIC_PULL_URL]: () => failureAnswer(503),
      [PULL_API_URL]: () => pullMetadataAnswer(),
      [COMPARE_API_URL]: () =>
        new Response(DIFF, {
          headers: {
            'Content-Type': `${DIFF_MEDIA_TYPE}; charset=utf-8`,
            'x-ratelimit-remaining': '999',
            'x-ratelimit-reset': String(now / 1000 + 120),
          },
        }),
    })
    const options = {
      cache,
      credentials: CREDENTIALS,
      appToken: APP_TOKEN,
      fetch: upstream.fetchImpl,
    }

    const first = await handleDiffRequest(diffRequest('path=/acme/widgets/pull/7'), options)
    const second = await handleDiffRequest(diffRequest('path=/acme/widgets/pull/7'), options)

    expect(first.status).toBe(200)
    expect(await first.text()).toBe(DIFF)
    expect(second.status).toBe(503)
    expect(upstream.calls.map((call) => call.url)).toEqual([
      PUBLIC_PULL_URL,
      PULL_API_URL,
      COMPARE_API_URL,
      PUBLIC_PULL_URL,
    ])
    expect(maxAge(entries, RESERVED_KEY)).toBe('public, max-age=120')
    expect(warn).toHaveBeenCalledWith(
      'diff app fallback withheld',
      expect.objectContaining({hold: 'reserved'}),
    )
  } finally {
    clock.mockRestore()
    warn.mockRestore()
  }
})

test('a signed-in diff never consults the app budget', async () => {
  const warn = spyOnWarnings()
  const match = vi.fn<ResponseCache['match']>(async () => undefined)
  const cache: ResponseCache = {match, put: async () => undefined}
  const upstream = stubUpstream({
    [PUBLIC_PULL_URL]: (call) =>
      call.authorization === VISITOR_AUTH ? diffAnswer() : failureAnswer(503),
  })

  const response = await handleDiffRequest(
    diffRequest('path=/acme/widgets/pull/7', SESSION_COOKIE),
    {cache, credentials: CREDENTIALS, appToken: APP_TOKEN, fetch: upstream.fetchImpl},
  )

  expect(response.status).toBe(200)
  expect(match).not.toHaveBeenCalled()
  warn.mockRestore()
})
