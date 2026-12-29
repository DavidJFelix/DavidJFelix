#!/usr/bin/env bun
// Deletes the Worker and the R2 files of a pull request's preview. A preview
// that is already gone is not an error, so a failed run is safe to run again.
// Needs PR_NUMBER, CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.

import * as z from 'zod'
import {type Preview, previewBucket, previewOf} from './preview'

const objectsSchema = z.object({result: z.array(z.object({key: z.string()}))})

export interface DestroyPreviewParams {
  readonly preview: Preview
  readonly accountId: string
  readonly apiToken: string
  // Test seam: replaces the network call.
  readonly fetch?: (url: string, init: RequestInit) => Promise<Response>
}

export async function destroyPreview({
  preview,
  accountId,
  apiToken,
  fetch: fetchImpl = fetch,
}: DestroyPreviewParams): Promise<{readonly deletedFiles: number}> {
  const requestIfFound = async (method: string, path: string): Promise<Response | null> => {
    const response = await fetchImpl(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}${path}`,
      {method, headers: {authorization: `Bearer ${apiToken}`}},
    )
    if (response.status === 404) {
      return null
    }
    if (!response.ok) {
      throw new Error(`${method} ${path} -> HTTP ${response.status} ${await response.text()}`)
    }
    return response
  }

  const objects = `/r2/buckets/${previewBucket}/objects`
  const deleteFiles = async (deleted: number): Promise<number> => {
    const list = await requestIfFound(
      'GET',
      `${objects}?prefix=${encodeURIComponent(preview.prefix)}`,
    )
    const keys = list === null ? [] : objectsSchema.parse(await list.json()).result
    if (keys.length === 0) {
      return deleted
    }
    // The API wants the slashes of a key as they are.
    await Promise.all(
      keys.map(({key}) =>
        requestIfFound('DELETE', `${objects}/${key.split('/').map(encodeURIComponent).join('/')}`),
      ),
    )
    // One list answer holds only one page, so list again until none are left.
    return deleteFiles(deleted + keys.length)
  }

  await requestIfFound('DELETE', `/workers/scripts/${preview.worker}?force=true`)
  return {deletedFiles: await deleteFiles(0)}
}

if (import.meta.main) {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID
  const apiToken = process.env.CLOUDFLARE_API_TOKEN
  if (!accountId || !apiToken) {
    throw new Error('CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are required')
  }
  const preview = previewOf(process.env.PR_NUMBER)
  const {deletedFiles} = await destroyPreview({preview, accountId, apiToken})
  console.log(`deleted ${preview.worker} and ${deletedFiles} file(s) under ${preview.prefix}`)
}
