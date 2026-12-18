import {expect, test, vi} from 'vitest'
import type {OgCache} from './card'
import {ogCard} from './card'
import {pngSize} from './png'
import {nodeRuntime} from './runtime/node'
import {ogImageSize} from './tags'
import {readDeployedVersion} from './version'

const env = vi.hoisted((): {CF_VERSION_METADATA?: unknown} => ({}))
vi.mock('cloudflare:workers', () => ({env}))

const deploy = (metadata: unknown) => {
  env.CF_VERSION_METADATA = metadata
}

const runtime = await nodeRuntime()
const card = {runtime, title: 'pkg.dog', description: 'Package docs.', siteName: 'pkg.dog'}
const request = new Request('https://pkg.dog/og/default.png')

const mapCache = () => {
  const entries = new Map<string, Response>()
  const cache: OgCache = {
    match: async (key) => entries.get(key.url),
    put: async (key, response) => {
      entries.set(key.url, response)
    },
  }
  return {cache, entries}
}

test.each([
  ['the id of the version metadata', {id: 'a1b2c3', tag: '', timestamp: '2026-12-18'}, 'a1b2c3'],
  ['nothing without the binding', undefined, undefined],
  ['nothing for a binding with an empty id', {id: '', tag: '', timestamp: ''}, undefined],
])('reads %s', async (_name, metadata, version) => {
  deploy(metadata)
  expect(await readDeployedVersion()).toBe(version)
})

test('a deploy keys its cards apart from the cards of the version before it', async () => {
  const {cache, entries} = mapCache()
  const handler = ogCard({...card, cache, version: readDeployedVersion})

  deploy({id: 'v1'})
  await handler(request)
  await handler(request)
  deploy({id: 'v2'})
  await handler(request)

  expect([...entries.keys()]).toEqual([`${request.url}?v=v1`, `${request.url}?v=v2`])
})

test('without the binding, the card still serves and keys the cache by its URL alone', async () => {
  const {cache, entries} = mapCache()
  deploy(undefined)

  const response = await ogCard({...card, cache, version: readDeployedVersion})(request)

  expect(response.status).toBe(200)
  expect(pngSize(new Uint8Array(await response.arrayBuffer()))).toEqual(ogImageSize)
  expect([...entries.keys()]).toEqual([request.url])
})
