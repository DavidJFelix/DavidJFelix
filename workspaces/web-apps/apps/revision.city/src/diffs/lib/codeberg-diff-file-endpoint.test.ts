import {expect, test, vi} from 'vitest'

import {handleCodebergDiffFileRequest} from './codeberg-diff-file-endpoint'
import {MAX_EXPANDED_FILE_BYTES} from './diff-file-expansion'

type FetchLike = (...args: Parameters<typeof fetch>) => ReturnType<typeof fetch>

const API = 'https://codeberg.org/api/v1/repos/acme/widgets'
const COMMIT_QUERY = 'path=/acme/widgets/commit/83fea5e&type=change&name=README.md'
const CHUNK_BYTES = 64 * 1024
const BYTES_READ_BEFORE_STOP = MAX_EXPANDED_FILE_BYTES + CHUNK_BYTES
const LARGE_FILE_BYTES = 2 * MAX_EXPANDED_FILE_BYTES
const NUL = 0x00
const NEWLINE = 0x0a

function fileRequest(search: string): Request {
  return new Request(`https://revision.city/api/diffs/codeberg-diff-file?${search}`)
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

function stubCodeberg(readFile?: (url: string) => Response) {
  return vi.fn<FetchLike>(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url === `${API}/git/commits/83fea5e`) {
      return Response.json({sha: 'commit-sha', parents: [{sha: 'parent-sha'}]})
    }
    return readFile?.(url) ?? new Response(url.includes('ref=parent-sha') ? 'old\n' : 'new\n')
  })
}

test('answers with both sides of a changed file', async () => {
  const response = await handleCodebergDiffFileRequest(
    fileRequest('path=/acme/widgets/commit/83fea5e&type=change&name=README.md'),
    {fetch: stubCodeberg()},
  )

  expect(response.status).toBe(200)
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  expect(await response.json()).toMatchObject({
    oldFile: {contents: 'old\n'},
    newFile: {contents: 'new\n'},
  })
})

test.each([
  {name: 'no path', search: 'type=change&name=README.md'},
  {name: 'no name', search: 'path=/acme/widgets/commit/83fea5e&type=change'},
  {name: 'an unknown type', search: 'path=/acme/widgets/commit/83fea5e&type=moved&name=README.md'},
])('rejects a request with $name without a fetch', async ({search}) => {
  const fetcher = stubCodeberg()

  const response = await handleCodebergDiffFileRequest(fileRequest(search), {fetch: fetcher})

  expect(response.status).toBe(400)
  expect(fetcher).not.toHaveBeenCalled()
})

test('rejects a compare path with 400 without a fetch', async () => {
  const fetcher = stubCodeberg()

  const response = await handleCodebergDiffFileRequest(
    fileRequest('path=/acme/widgets/compare/v1...v2&type=change&name=README.md'),
    {fetch: fetcher},
  )

  expect(response.status).toBe(400)
  expect(await response.json()).toEqual({error: 'Unsupported Codeberg diff path.'})
  expect(fetcher).not.toHaveBeenCalled()
})

test.each([
  {upstream: 404, status: 404},
  {upstream: 429, status: 429},
  {upstream: 500, status: 502},
])(
  'answers $status with the reason when Codeberg answers $upstream',
  async ({upstream, status}) => {
    const response = await handleCodebergDiffFileRequest(
      fileRequest('path=/acme/widgets/pulls/7&type=change&name=README.md'),
      {fetch: vi.fn<FetchLike>(async () => new Response('', {status: upstream}))},
    )

    expect(response.status).toBe(status)
    expect(await response.json()).toEqual({
      error: `Codeberg pull acme/widgets#7 failed (${upstream}).`,
    })
  },
)

test.each([
  {
    name: 'the new side declares a Content-Length over the limit',
    largeRef: 'commit-sha',
    body: {bytes: LARGE_FILE_BYTES, declaredBytes: MAX_EXPANDED_FILE_BYTES + 1},
    maxPulledBytes: 0,
  },
  {
    name: 'the new side streams past the limit with no Content-Length',
    largeRef: 'commit-sha',
    body: {bytes: LARGE_FILE_BYTES},
    maxPulledBytes: BYTES_READ_BEFORE_STOP,
  },
  {
    name: 'the old side streams past the limit with no Content-Length',
    largeRef: 'parent-sha',
    body: {bytes: LARGE_FILE_BYTES},
    maxPulledBytes: BYTES_READ_BEFORE_STOP,
  },
  {
    name: 'the new side declares a Content-Length under the limit and streams past it',
    largeRef: 'commit-sha',
    body: {bytes: LARGE_FILE_BYTES, declaredBytes: 10},
    maxPulledBytes: BYTES_READ_BEFORE_STOP,
  },
])('answers 413 and stops reading when $name', async ({largeRef, body, maxPulledBytes}) => {
  const largeFile = createCountingFileBody(body)
  const fetcher = stubCodeberg((url) =>
    url.includes(`ref=${largeRef}`) ? largeFile.response : new Response('small\n'),
  )

  const response = await handleCodebergDiffFileRequest(fileRequest(COMMIT_QUERY), {fetch: fetcher})

  expect(response.status).toBe(413)
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  expect(await response.json()).toEqual({
    error: 'README.md is larger than 5 MB, so the viewer cannot expand it.',
  })
  expect(largeFile.counter.pulledBytes).toBeLessThanOrEqual(maxPulledBytes)
})

test('expands a file of exactly the limit whose every byte JSON writes as two', async () => {
  const fullFile = {
    byte: NEWLINE,
    bytes: MAX_EXPANDED_FILE_BYTES,
    declaredBytes: MAX_EXPANDED_FILE_BYTES,
  }
  const fetcher = stubCodeberg((url) =>
    url.includes('ref=commit-sha')
      ? createCountingFileBody(fullFile).response
      : new Response('small\n'),
  )

  const response = await handleCodebergDiffFileRequest(fileRequest(COMMIT_QUERY), {fetch: fetcher})

  expect(response.status).toBe(200)
  const files: {newFile: {contents: string}} = await response.json()
  expect(files.newFile.contents).toHaveLength(MAX_EXPANDED_FILE_BYTES)
})

test.each([
  {side: 'new', largeRef: 'commit-sha'},
  {side: 'old', largeRef: 'parent-sha'},
])('answers 422 when the $side side is not text', async ({largeRef}) => {
  const fetcher = stubCodeberg((url) =>
    url.includes(`ref=${largeRef}`)
      ? createCountingFileBody({byte: NUL, bytes: 2_000_000}).response
      : new Response('small\n'),
  )

  const response = await handleCodebergDiffFileRequest(fileRequest(COMMIT_QUERY), {fetch: fetcher})

  expect(response.status).toBe(422)
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  expect(await response.json()).toEqual({
    error: 'README.md is not a text file, so the viewer cannot expand it.',
  })
})

test('expands a file with a few control characters', async () => {
  const contents = `a${String.fromCodePoint(0x00)}b${String.fromCodePoint(0x1b)}c\n`
  const fetcher = stubCodeberg((url) =>
    url.includes('ref=commit-sha') ? new Response(contents) : new Response('small\n'),
  )

  const response = await handleCodebergDiffFileRequest(fileRequest(COMMIT_QUERY), {fetch: fetcher})

  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({newFile: {contents}})
})
