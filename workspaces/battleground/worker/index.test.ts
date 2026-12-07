import {expect, test} from 'bun:test'
import {type GameFiles, handleRequest} from './index'

const wasmPath = 'battleground-abc123_bg.wasm'

const head = (key: string) => ({
  httpEtag: `"etag-${key}"`,
  writeHttpMetadata: (headers: Headers) => {
    headers.set('content-type', 'application/wasm')
    headers.set('cache-control', 'public, max-age=31536000, immutable')
  },
})

const fakeGameFiles = (files: Record<string, string>): GameFiles => ({
  get: async (key) =>
    key in files ? {...head(key), body: new Response(files[key]).body as ReadableStream} : null,
  head: async (key) => (key in files ? head(key) : null),
})

const env = {GAME_FILES: fakeGameFiles({[wasmPath]: 'wasm bytes'})}

test('GET serves the R2 object with its stored headers', async () => {
  const response = await handleRequest(new Request(`https://game.test/${wasmPath}`), env)
  expect(response.status).toBe(200)
  expect(await response.text()).toBe('wasm bytes')
  expect(response.headers.get('content-type')).toBe('application/wasm')
  expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
  expect(response.headers.get('etag')).toBe(`"etag-${wasmPath}"`)
})

test('HEAD answers with the headers and no body', async () => {
  const request = new Request(`https://game.test/${wasmPath}`, {method: 'HEAD'})
  const response = await handleRequest(request, env)
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toBe('application/wasm')
  expect(await response.text()).toBe('')
})

test('a missing object is a 404', async () => {
  const response = await handleRequest(new Request('https://game.test/assets/none.png'), env)
  expect(response.status).toBe(404)
})

test('an encoded path finds the object with the decoded key', async () => {
  const files = {GAME_FILES: fakeGameFiles({'assets/big map.png': 'png'})}
  const response = await handleRequest(new Request('https://game.test/assets/big%20map.png'), files)
  expect(await response.text()).toBe('png')
})

test('other methods are refused', async () => {
  const request = new Request(`https://game.test/${wasmPath}`, {method: 'PUT', body: 'x'})
  const response = await handleRequest(request, env)
  expect(response.status).toBe(405)
  expect(response.headers.get('allow')).toBe('GET, HEAD')
})
