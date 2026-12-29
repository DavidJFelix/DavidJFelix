import {expect, test} from 'bun:test'
import {destroyPreview} from './destroy-preview'
import {previewOf} from './preview'

const account = 'https://api.cloudflare.com/client/v4/accounts/acct'
const objects = `${account}/r2/buckets/battleground-preview-files/objects`

interface FakeCloudflareParams {
  readonly workers: Set<string>
  readonly files: Set<string>
  readonly pageSize?: number
}

const fakeCloudflare =
  ({workers, files, pageSize = 2}: FakeCloudflareParams) =>
  async (url: string, init: RequestInit): Promise<Response> => {
    const {pathname, searchParams} = new URL(url)
    if (init.method === 'GET') {
      const prefix = searchParams.get('prefix') ?? ''
      const keys = [...files].filter((key) => key.startsWith(prefix)).slice(0, pageSize)
      return Response.json({success: true, result: keys.map((key) => ({key}))})
    }
    const isFile = url.startsWith(objects)
    const name = isFile
      ? decodeURIComponent(url.slice(objects.length + 1))
      : (pathname.split('/').at(-1) ?? '')
    return (isFile ? files : workers).delete(name)
      ? Response.json({success: true})
      : Response.json({success: false}, {status: 404})
  }

const answer = (status: number) => async () => Response.json({success: false}, {status})

const params = {preview: previewOf('1'), accountId: 'acct', apiToken: 'token'}

test('deletes the Worker and every page of files, and keeps the other previews', async () => {
  const workers = new Set(['battleground', 'battleground-pr-1', 'battleground-pr-12'])
  const files = new Set(['pr-1/a.wasm', 'pr-1/b.wasm', 'pr-1/assets/big map.png', 'pr-12/a.wasm'])
  const {deletedFiles} = await destroyPreview({...params, fetch: fakeCloudflare({workers, files})})
  expect(deletedFiles).toBe(3)
  expect([...workers]).toEqual(['battleground', 'battleground-pr-12'])
  expect([...files]).toEqual(['pr-12/a.wasm'])
})

test('deletes the files when the Worker is already gone', async () => {
  const files = new Set(['pr-1/a.wasm'])
  await destroyPreview({...params, fetch: fakeCloudflare({workers: new Set(), files})})
  expect(files.size).toBe(0)
})

test('a preview that never existed deletes nothing', async () => {
  expect(await destroyPreview({...params, fetch: answer(404)})).toEqual({deletedFiles: 0})
})

test('a refused request fails', async () => {
  await expect(destroyPreview({...params, fetch: answer(403)})).rejects.toThrow('HTTP 403')
})
