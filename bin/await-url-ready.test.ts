import {expect, setSystemTime, test} from 'bun:test'
import {type AwaitReadyOptions, awaitReady, probeUploadId, probeUrl} from './await-url-ready'

// awaitReady reads Date.now, which setSystemTime mocks; the injected sleep
// advances that mocked clock instead of actually sleeping (Bun fakes dates,
// not timers), so deadline behavior plays out instantly and deterministically.
// Resetting in finally keeps the mocked clock from leaking into other files.
async function runWithFakeTime(options: Omit<AwaitReadyOptions, 'sleep'>) {
  // Nonzero base: Bun treats epoch 0 as setSystemTime's "reset" sentinel and
  // silently ignores it, leaving Date.now real. With real time and no-op
  // sleeps the deadline loop degenerates into a memory-eating spin, so fail
  // fast if the mock ever stops taking effect.
  let t = 1_000_000
  setSystemTime(new Date(t))
  if (Date.now() !== t) {
    throw new Error('setSystemTime did not mock Date.now')
  }
  const sleep = (ms: number) => {
    t += ms
    setSystemTime(new Date(t))
    return Promise.resolve()
  }
  try {
    return await awaitReady({...options, sleep})
  } finally {
    setSystemTime()
  }
}

// Probe stub scripted per route path: each visit to a path consumes the next
// detail in its list, and the last entry repeats forever. 'HTTP 200' is a
// success, everything else a failure; unscripted paths always succeed.
function routeProbe(script: Record<string, Array<string>>) {
  const seen: Array<string> = []
  const visits = new Map<string, number>()
  const probe = (url: string) => {
    seen.push(url)
    const path = new URL(url).pathname
    const details = script[path] ?? ['HTTP 200']
    const visit = visits.get(path) ?? 0
    visits.set(path, visit + 1)
    const detail = details[Math.min(visit, details.length - 1)] ?? 'HTTP 200'
    return Promise.resolve({ok: detail === 'HTTP 200', detail})
  }
  return {probe, seen}
}

const base = {
  url: 'https://app-pr-1.acct.workers.dev/',
  routes: ['/'],
  deadlineMs: 60_000,
  consecutive: 3,
  intervalMs: 1_000,
  log: () => {},
}

test('ready once early 404s give way to consecutive successes', async () => {
  const {probe} = routeProbe({'/': ['HTTP 404', 'HTTP 404', 'HTTP 200']})

  const result = await runWithFakeTime({...base, probe})

  expect(result.ready).toBe(true)
  expect(result.rounds).toBe(5)
  expect(result.lastDetail).toBe('all 1 route(s) OK')
})

test('a flap after a success restarts the streak instead of counting toward it', async () => {
  const {probe} = routeProbe({'/': ['HTTP 200', 'HTTP 404', 'HTTP 200']})

  const result = await runWithFakeTime({...base, probe})

  // The 404 on round 2 reset the streak, so readiness needs the three fresh
  // 200s of rounds 3-5; had the pre-flap 200 counted, round 4 would have done.
  expect(result.ready).toBe(true)
  expect(result.rounds).toBe(5)
})

test('persistent 404 fails at the deadline with the failing route named', async () => {
  const {probe} = routeProbe({'/': ['HTTP 404']})

  const result = await runWithFakeTime({...base, deadlineMs: 5_000, probe})

  expect(result.ready).toBe(false)
  expect(result.rounds).toBe(5)
  expect(result.elapsedMs).toBe(5_000)
  expect(result.lastDetail).toBe('/ -> HTTP 404')
})

test('one stale route holds the gate even while the others serve', async () => {
  // The PR #341 failure shape: /chat serves immediately, but / keeps serving
  // a stale 404 (per-URL cache) for a while after deploy. The gate must not
  // report ready until every route serves.
  const {probe} = routeProbe({'/': ['HTTP 404', 'HTTP 404', 'HTTP 200'], '/chat': ['HTTP 200']})

  const result = await runWithFakeTime({...base, routes: ['/', '/chat'], probe})

  expect(result.ready).toBe(true)
  expect(result.rounds).toBe(5)
})

test('probes the exact bare route urls downstream checks will fetch', async () => {
  // No query-string cache-busting, no path rewriting: responses are cached
  // per full URL, so probing anything but the exact URL smoke and Playwright
  // fetch lets a stale per-URL 404 slip through the gate.
  const {probe, seen} = routeProbe({})

  await runWithFakeTime({...base, routes: ['/', '/chat'], probe})

  expect(new Set(seen)).toEqual(
    new Set(['https://app-pr-1.acct.workers.dev/', 'https://app-pr-1.acct.workers.dev/chat']),
  )
})

test('an earlier upload that still answers holds the gate while every route serves', async () => {
  // given: routes that serve, and an alias that alternates between two uploads before it settles
  const {probe} = routeProbe({})
  const missed = [10, 0, 3, 0]
  const probeUpload = () => {
    const count = missed.shift() ?? 0
    return Promise.resolve({ok: count === 0, detail: `${count} of 10 requests missed this upload`})
  }
  const lines: Array<string> = []

  // when
  const result = await runWithFakeTime({
    ...base,
    probe,
    probeUpload,
    log: (line) => lines.push(line),
  })

  // then: the good round 2 does not count, because round 3 found the earlier upload again
  expect(result.ready).toBe(true)
  expect(result.rounds).toBe(6)
  expect(lines[0]).toContain('upload id -> 10 of 10 requests missed this upload')
})

const uploadIdAnswers: Array<[string, () => Response, boolean]> = [
  ['the id of this upload', () => new Response('new-id'), true],
  ['the id of an earlier upload', () => new Response('old-id'), false],
  ['a 404', () => new Response('error code: 404', {status: 404}), false],
  ['the page of a single-page app', () => new Response('<html></html>'), false],
  [
    'a redirect to a login page',
    () => new Response(null, {status: 302, headers: {location: 'https://login.example/'}}),
    false,
  ],
]

test.each(uploadIdAnswers)(
  'probeUploadId, when the host answers with %s',
  async (_, answer, ok) => {
    const result = await probeUploadId({
      base: 'https://pr-1-app.acct.workers.dev/',
      uploadId: 'new-id',
      requests: 2,
      fetch: () => Promise.resolve(answer()),
    })

    expect(result).toEqual({ok, detail: `${ok ? 0 : 2} of 2 requests missed this upload`})
  },
)

test('probeUploadId counts each request that gets an earlier upload or no answer', async () => {
  // given
  const urls: Array<string> = []
  const answers = [
    Promise.resolve(new Response('new-id')),
    Promise.resolve(new Response('old-id')),
    Promise.reject(new Error('connect ETIMEDOUT')),
  ]

  // when
  const result = await probeUploadId({
    base: 'https://pr-1-app.acct.workers.dev/',
    uploadId: 'new-id',
    requests: answers.length,
    fetch: (url) => {
      urls.push(url.href)
      return answers[urls.length - 1] ?? Promise.reject(new Error('one request too many'))
    },
  })

  // then
  expect(result).toEqual({ok: false, detail: '2 of 3 requests missed this upload'})
  expect(new Set(urls)).toEqual(
    new Set(['https://pr-1-app.acct.workers.dev/preview-upload-id.txt']),
  )
})

test('probes open a new connection for each request', async () => {
  // given: a local server that counts the connections it accepts
  let connections = 0
  using server = Bun.listen({
    hostname: '127.0.0.1',
    port: 0,
    socket: {
      open: () => {
        connections += 1
      },
      data: (socket) => {
        socket.write('HTTP/1.1 200 OK\r\ncontent-length: 6\r\n\r\nnew-id')
      },
    },
  })
  const url = `http://127.0.0.1:${server.port}/`

  // when: requests that run one after the other, so that a kept connection could be used again
  await probeUrl(url)
  await probeUrl(url)
  await probeUploadId({base: url, uploadId: 'new-id', requests: 1})

  // then
  expect(connections).toBe(3)
})

test('probeUrl treats a redirect to the Cloudflare Access login page as not ready', async () => {
  // given: the 302 a host behind Access gives a request without a valid service token
  // cSpell:words cloudflareaccess -- the hostname every Access login page lives under
  const login = 'https://acct.cloudflareaccess.com/cdn-cgi/access/login/pr-1-app.acct.workers.dev'
  const fetchImpl = () =>
    Promise.resolve(new Response(null, {status: 302, headers: {location: login}}))

  // when
  const probe = await probeUrl('https://pr-1-app.acct.workers.dev/', fetchImpl)

  // then
  expect(probe.ok).toBe(false)
  expect(probe.detail).toContain('Cloudflare Access')
})

test('probeUrl never follows a redirect to another origin, so the Access headers stay on the host', async () => {
  // given: a host that redirects to another origin, and a fetch that follows redirects unless the
  // request says not to, as a real fetch does
  const urls: Array<string> = []
  const fetchImpl = (url: URL, init: RequestInit): Promise<Response> => {
    urls.push(url.href)
    if (url.origin === 'https://other.example') {
      return Promise.resolve(new Response('ok'))
    }
    const redirect = new Response(null, {
      status: 302,
      headers: {location: 'https://other.example/'},
    })
    return init.redirect === 'manual'
      ? Promise.resolve(redirect)
      : fetchImpl(new URL('https://other.example/'), init)
  }

  // when
  const probe = await probeUrl('https://pr-1-app.acct.workers.dev/', fetchImpl)

  // then
  expect(probe).toEqual({ok: false, detail: 'redirected to another origin, https://other.example'})
  expect(urls).toEqual(['https://pr-1-app.acct.workers.dev/'])
})

test('probeUrl treats a 2xx response as ready', async () => {
  const result = await probeUrl('https://example.workers.dev/', () =>
    Promise.resolve(new Response('ok')),
  )
  expect(result).toEqual({ok: true, detail: 'HTTP 200'})
})

test('probeUrl reports the status of a non-2xx response', async () => {
  const result = await probeUrl('https://example.workers.dev/', () =>
    Promise.resolve(new Response('error code: 404', {status: 404})),
  )
  expect(result).toEqual({ok: false, detail: 'HTTP 404'})
})

test('probeUrl reports a network failure as not ready instead of throwing', async () => {
  const result = await probeUrl('https://example.workers.dev/', () =>
    Promise.reject(new Error('connect ETIMEDOUT')),
  )
  expect(result).toEqual({ok: false, detail: 'connect ETIMEDOUT'})
})
