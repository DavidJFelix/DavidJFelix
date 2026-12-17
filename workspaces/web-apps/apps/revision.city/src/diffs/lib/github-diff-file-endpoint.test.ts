import {expect, test, vi} from 'vitest'

import {MAX_EXPANDED_FILE_BYTES} from './diff-file-expansion'
import {encodeCookiePayload} from './github-auth'
import {handleGitHubDiffFileRequest} from './github-diff-file-endpoint'
import {clearGitHubDiffFileServerCache} from './github-diff-file-server'

// fetch by call signature only: lib.dom types `typeof fetch` with a required
// static `preconnect`, which a stub cannot (and need not) satisfy.
type FetchLike = (...args: Parameters<typeof fetch>) => ReturnType<typeof fetch>

const ORIGIN = 'https://revision.city'
const CREDENTIALS = {clientId: 'Iv1.test-client', clientSecret: 'test-secret'}
const FILE_QUERY = 'path=/owner/repo/pull/7&name=src/a.ts&type=change'
const SESSION_COOKIE = `diffs-github-auth=${encodeCookiePayload({accessToken: 'ghu_token', login: 'reviewer'})}`
const EXPIRED_SESSION_COOKIE = `diffs-github-auth=${encodeCookiePayload({
  accessToken: 'ghu_old',
  accessTokenExpiresAt: Date.now() - 1000,
  refreshToken: 'ghr_refresh',
  login: 'reviewer',
})}`
const TOO_LARGE_ERROR = 'src/a.ts is larger than 5 MB, so the viewer cannot expand it.'
const NOT_TEXT_ERROR = 'src/a.ts is not a text file, so the viewer cannot expand it.'
const CHUNK_BYTES = 64 * 1024
const BYTES_READ_BEFORE_STOP = MAX_EXPANDED_FILE_BYTES + CHUNK_BYTES
const LARGE_FILE_BYTES = 2 * MAX_EXPANDED_FILE_BYTES
const NUL = 0x00
const NEWLINE = 0x0a

function fileRequest(query: string, cookie?: string): Request {
  return new Request(`${ORIGIN}/api/diffs/github-diff-file?${query}`, {
    headers: cookie === undefined ? {} : {cookie},
  })
}

function requestURL(input: Parameters<FetchLike>[0]): string {
  return typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
}

interface FileBody {
  byte?: number
  bytes: number
  declaredBytes?: number
}

// Makes each chunk only when a reader pulls it, so the test does not keep the whole file in memory.
function createCountingFileBody({byte = 0x61, bytes, declaredBytes}: FileBody) {
  const counter = {pulledBytes: 0}
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        const chunkBytes = Math.min(CHUNK_BYTES, bytes - counter.pulledBytes)
        if (chunkBytes === 0) {
          controller.close()
          return
        }
        counter.pulledBytes += chunkBytes
        controller.enqueue(new Uint8Array(chunkBytes).fill(byte))
      },
    },
    {highWaterMark: 0},
  )
  const headers = declaredBytes === undefined ? undefined : {'Content-Length': `${declaredBytes}`}
  return {counter, response: new Response(stream, {headers})}
}

interface StubGitHubOptions {
  pullStatus?: number
  readFile?: (url: string) => Response
}

// Answers the token refresh, ref resolution and file reads. A pull request
// lookup answers `pullStatus`.
function stubGitHub({pullStatus = 200, readFile}: StubGitHubOptions = {}) {
  return vi.fn<FetchLike>(async (input) => {
    const url = requestURL(input)
    if (url.includes('/login/oauth/access_token')) {
      return Response.json({access_token: 'ghu_new', expires_in: 28_800})
    }
    if (url.includes('/pulls/7')) {
      return Response.json(
        {
          base: {sha: 'base-sha', repo: {full_name: 'owner/repo'}},
          head: {sha: 'head-sha', repo: {full_name: 'owner/repo'}},
        },
        {status: pullStatus},
      )
    }
    if (url.includes('/compare/')) {
      return Response.json({merge_base_commit: {sha: 'merge-base-sha'}})
    }
    return readFile?.(url) ?? new Response('export function greet() {}\n')
  })
}

function authorizationHeaders(fetcher: ReturnType<typeof stubGitHub>): (string | null)[] {
  return fetcher.mock.calls.map(([, init]) => new Headers(init?.headers).get('authorization'))
}

test('a request without the file parameters is refused', async () => {
  clearGitHubDiffFileServerCache()
  const fetcher = stubGitHub()

  const response = await handleGitHubDiffFileRequest(fileRequest('path=/owner/repo/pull/7'), {
    credentials: CREDENTIALS,
    fetch: fetcher,
  })

  expect(response.status).toBe(400)
  expect(fetcher).not.toHaveBeenCalled()
})

test('a signed-out request asks for a sign-in and does not call GitHub', async () => {
  clearGitHubDiffFileServerCache()
  const fetcher = stubGitHub()

  const response = await handleGitHubDiffFileRequest(fileRequest(FILE_QUERY), {
    credentials: CREDENTIALS,
    fetch: fetcher,
  })

  expect(response.status).toBe(401)
  expect(fetcher).not.toHaveBeenCalled()
})

test('a signed-in read sends the session token and does not use the shared cache', async () => {
  clearGitHubDiffFileServerCache()
  const fetcher = stubGitHub()
  const options = {credentials: CREDENTIALS, fetch: fetcher}

  const first = await handleGitHubDiffFileRequest(fileRequest(FILE_QUERY, SESSION_COOKIE), options)
  const callsForOneRead = fetcher.mock.calls.length
  await handleGitHubDiffFileRequest(fileRequest(FILE_QUERY, SESSION_COOKIE), options)

  expect(first.status).toBe(200)
  expect(await first.json()).toMatchObject({newFile: {contents: 'export function greet() {}\n'}})
  expect(authorizationHeaders(fetcher).every((header) => header === 'Bearer ghu_token')).toBe(true)
  expect(fetcher.mock.calls.length).toBe(callsForOneRead * 2)
})

test('a GitHub failure answers with the loader status', async () => {
  clearGitHubDiffFileServerCache()
  const fetcher = stubGitHub({pullStatus: 404})

  const response = await handleGitHubDiffFileRequest(fileRequest(FILE_QUERY, SESSION_COOKIE), {
    credentials: CREDENTIALS,
    fetch: fetcher,
  })

  expect(response.status).toBe(404)
  expect(await response.json()).toHaveProperty('error')
})

test('a refreshed session cookie reaches the browser', async () => {
  clearGitHubDiffFileServerCache()
  const fetcher = stubGitHub()

  const response = await handleGitHubDiffFileRequest(
    fileRequest(FILE_QUERY, EXPIRED_SESSION_COOKIE),
    {credentials: CREDENTIALS, fetch: fetcher},
  )

  expect(response.status).toBe(200)
  expect(response.headers.get('set-cookie')).toContain('diffs-github-auth=')
  expect(authorizationHeaders(fetcher)).toContain('Bearer ghu_new')
})

test.each([
  {
    name: 'the new side declares a Content-Length over the limit',
    largeRef: 'head-sha',
    body: {bytes: LARGE_FILE_BYTES, declaredBytes: MAX_EXPANDED_FILE_BYTES + 1},
    maxPulledBytes: 0,
  },
  {
    name: 'the new side streams past the limit with no Content-Length',
    largeRef: 'head-sha',
    body: {bytes: LARGE_FILE_BYTES},
    maxPulledBytes: BYTES_READ_BEFORE_STOP,
  },
  {
    name: 'the old side streams past the limit with no Content-Length',
    largeRef: 'merge-base-sha',
    body: {bytes: LARGE_FILE_BYTES},
    maxPulledBytes: BYTES_READ_BEFORE_STOP,
  },
  {
    name: 'the new side declares a Content-Length under the limit and streams past it',
    largeRef: 'head-sha',
    body: {bytes: LARGE_FILE_BYTES, declaredBytes: 10},
    maxPulledBytes: BYTES_READ_BEFORE_STOP,
  },
])('answers 413 and stops reading when $name', async ({largeRef, body, maxPulledBytes}) => {
  clearGitHubDiffFileServerCache()
  const largeFile = createCountingFileBody(body)
  const fetcher = stubGitHub({
    readFile: (url) =>
      url.includes(`ref=${largeRef}`) ? largeFile.response : new Response('small\n'),
  })

  const response = await handleGitHubDiffFileRequest(fileRequest(FILE_QUERY, SESSION_COOKIE), {
    credentials: CREDENTIALS,
    fetch: fetcher,
  })

  expect(response.status).toBe(413)
  expect(await response.json()).toEqual({error: TOO_LARGE_ERROR})
  expect(largeFile.counter.pulledBytes).toBeLessThanOrEqual(maxPulledBytes)
})

test('expands a file of exactly the limit whose every byte JSON writes as two', async () => {
  clearGitHubDiffFileServerCache()
  const fullFile = {
    byte: NEWLINE,
    bytes: MAX_EXPANDED_FILE_BYTES,
    declaredBytes: MAX_EXPANDED_FILE_BYTES,
  }
  const fetcher = stubGitHub({
    readFile: (url) =>
      url.includes('ref=head-sha')
        ? createCountingFileBody(fullFile).response
        : new Response('small\n'),
  })

  const response = await handleGitHubDiffFileRequest(fileRequest(FILE_QUERY, SESSION_COOKIE), {
    credentials: CREDENTIALS,
    fetch: fetcher,
  })

  expect(response.status).toBe(200)
  const files: {newFile: {contents: string}} = await response.json()
  expect(files.newFile.contents).toHaveLength(MAX_EXPANDED_FILE_BYTES)
})

test.each([
  {status: 413, body: {bytes: LARGE_FILE_BYTES, declaredBytes: LARGE_FILE_BYTES}},
  {status: 422, body: {byte: NUL, bytes: 2_000_000}},
])(
  'a $status answer keeps the refreshed session cookie and the cache headers',
  async ({status, body}) => {
    clearGitHubDiffFileServerCache()
    const fetcher = stubGitHub({readFile: () => createCountingFileBody(body).response})

    const response = await handleGitHubDiffFileRequest(
      fileRequest(FILE_QUERY, EXPIRED_SESSION_COOKIE),
      {credentials: CREDENTIALS, fetch: fetcher},
    )

    expect(response.status).toBe(status)
    expect(response.headers.get('set-cookie')).toContain('diffs-github-auth=')
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get('Vary')).toBe('Cookie')
  },
)

test.each([
  {side: 'new', largeRef: 'head-sha'},
  {side: 'old', largeRef: 'merge-base-sha'},
])('answers 422 when the $side side is not text', async ({largeRef}) => {
  clearGitHubDiffFileServerCache()
  const fetcher = stubGitHub({
    readFile: (url) =>
      url.includes(`ref=${largeRef}`)
        ? createCountingFileBody({byte: NUL, bytes: 2_000_000}).response
        : new Response('small\n'),
  })

  const response = await handleGitHubDiffFileRequest(fileRequest(FILE_QUERY, SESSION_COOKIE), {
    credentials: CREDENTIALS,
    fetch: fetcher,
  })

  expect(response.status).toBe(422)
  expect(await response.json()).toEqual({error: NOT_TEXT_ERROR})
})

test('expands a file with a few control characters', async () => {
  clearGitHubDiffFileServerCache()
  const contents = `a${String.fromCodePoint(0x00)}b${String.fromCodePoint(0x1b)}c\n`
  const fetcher = stubGitHub({
    readFile: (url) =>
      url.includes('ref=head-sha') ? new Response(contents) : new Response('small\n'),
  })

  const response = await handleGitHubDiffFileRequest(fileRequest(FILE_QUERY, SESSION_COOKIE), {
    credentials: CREDENTIALS,
    fetch: fetcher,
  })

  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({newFile: {contents}})
})
