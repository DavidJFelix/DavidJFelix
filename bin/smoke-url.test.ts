import {expect, test} from 'bun:test'
import type {SmokeFetch} from '@davidjfelix/smoke'
import {
  type SmokeProbe,
  checkProbe,
  retryCheck,
  smokeFailureEvent,
  smokeRunFields,
} from './smoke-url'

const base = 'https://example.com'
const webhook: SmokeProbe = {method: 'POST', path: '/api/github/webhook', status: 401}
const config: SmokeProbe = {
  method: 'GET',
  path: '/api/auth/github/config',
  status: 200,
  bodyIncludes: '"configured":true',
}

// Answers each call with the next response in the list.
const fakeFetch = (responses: readonly Response[]) => {
  const calls: Array<{url: string; method: string | undefined}> = []
  const fetch: SmokeFetch = async (url, init) => {
    calls.push({url: url.href, method: init.method})
    const response = responses[calls.length - 1]
    if (!response) {
      throw new Error('no more fake responses')
    }
    return response
  }
  return {fetch, calls}
}

const noSleep = async () => undefined

test('a probe passes on its exact status and body text', async () => {
  const {fetch, calls} = fakeFetch([
    Response.json({configured: true, callbackURL: `${base}/api/auth/github/callback`}),
  ])

  expect(await checkProbe({base, probe: config, fetch})).toBeNull()
  expect(calls).toEqual([{url: `${base}/api/auth/github/config`, method: 'GET'}])
})

test('a probe fails on a different status and names both statuses', async () => {
  // 503 is the answer when reviews are not set up, the failure the probe is for.
  const {fetch} = fakeFetch([Response.json({error: 'not set up'}, {status: 503})])

  expect(await checkProbe({base, probe: webhook, fetch})).toBe(
    'POST /api/github/webhook -> HTTP 503, wanted HTTP 401',
  )
})

test('a probe fails on its status without the body text', async () => {
  const {fetch} = fakeFetch([Response.json({configured: false})])

  expect(await checkProbe({base, probe: config, fetch})).toBe(
    'GET /api/auth/github/config -> HTTP 200 without the expected body text',
  )
})

test('a probe that fails and then passes passes on retry and counts both attempts', async () => {
  const {fetch, calls} = fakeFetch([
    new Response(null, {status: 502}),
    new Response(null, {status: 401}),
  ])
  const delays: Array<number> = []

  const result = await retryCheck({
    check: () => checkProbe({base, probe: webhook, fetch}),
    attempts: 3,
    retryDelayMs: 5,
    sleep: async (ms) => delays.push(ms),
  })

  expect(result).toEqual({problem: null, attemptsUsed: 2})
  expect(calls).toHaveLength(2)
  expect(delays).toEqual([5])
})

test('each retry logs the problem of the failed attempt', async () => {
  const {fetch} = fakeFetch([
    new Response(null, {status: 502}),
    new Response(null, {status: 503}),
    new Response(null, {status: 504}),
  ])
  const lines: Array<string> = []

  await retryCheck({
    check: () => checkProbe({base, probe: webhook, fetch}),
    attempts: 3,
    retryDelayMs: 0,
    sleep: noSleep,
    logRetry: (line) => lines.push(line),
  })

  expect(lines).toEqual([
    'retry after: POST /api/github/webhook -> HTTP 502, wanted HTTP 401 (attempts left: 2)',
    'retry after: POST /api/github/webhook -> HTTP 503, wanted HTTP 401 (attempts left: 1)',
  ])
})

test('a check that never passes returns its last problem and uses every attempt', async () => {
  const {fetch} = fakeFetch([new Response(null, {status: 502}), new Response(null, {status: 503})])

  expect(
    await retryCheck({
      check: () => checkProbe({base, probe: webhook, fetch}),
      attempts: 2,
      retryDelayMs: 0,
      sleep: noSleep,
    }),
  ).toEqual({problem: 'POST /api/github/webhook -> HTTP 503, wanted HTTP 401', attemptsUsed: 2})
})

test('a failed run becomes one Sentry event with every problem, in one issue per app', () => {
  const problems = ['/ -> /assets/index-a1.js -> HTTP 404', 'POST /api/github/webhook -> HTTP 503']

  expect(
    smokeFailureEvent({
      app: 'revision.city',
      url: 'https://revision.city',
      release: 'abc123',
      attempts: 24,
      problems,
    }),
  ).toEqual({
    message: [
      'Production smoke check failed',
      '/ -> /assets/index-a1.js -> HTTP 404',
      'POST /api/github/webhook -> HTTP 503',
    ].join('\n'),
    environment: 'production',
    release: 'abc123',
    fingerprint: ['production-smoke-check'],
    tags: {app: 'revision.city'},
    extra: {url: 'https://revision.city', attempts: 24, problems},
  })
})

test('a passed run becomes Honeycomb fields without a problem', () => {
  expect(
    smokeRunFields({
      app: 'revision.city',
      url: 'https://revision.city',
      release: 'abc123',
      attemptsUsed: 7,
      secondsWaited: 31.04,
      problems: [],
    }),
  ).toEqual({
    app: 'revision.city',
    url: 'https://revision.city',
    sha: 'abc123',
    result: 'pass',
    attempts_used: 7,
    seconds_waited: 31,
  })
})

test('a failed run becomes Honeycomb fields with the first problem', () => {
  expect(
    smokeRunFields({
      app: 'revision.city',
      url: 'https://revision.city',
      release: undefined,
      attemptsUsed: 24,
      secondsWaited: 121.36,
      problems: ['/ -> /assets/index-a1.js -> HTTP 404', '/diffs -> HTTP 500'],
    }),
  ).toEqual({
    app: 'revision.city',
    url: 'https://revision.city',
    result: 'fail',
    attempts_used: 24,
    seconds_waited: 121.4,
    first_problem: '/ -> /assets/index-a1.js -> HTTP 404',
  })
})
