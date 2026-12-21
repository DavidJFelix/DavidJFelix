import {claimPageReload} from './claim-page-reload'

type ChunkFetch = (...args: Parameters<typeof fetch>) => ReturnType<typeof fetch>

const CHECK_TIMEOUT_MS = 5000

// Chromium and Firefox put the chunk URL at the end of the import error message. Vite puts the path
// of a stylesheet at the end of its own preload error. Safari gives no URL.
const ASSET_URL_PATTERN = /(?:https?:\/\/|\/assets\/)\S+$/

export interface FindChunkToReloadParams {
  error: unknown
  pageUrl: string
  fetch?: ChunkFetch
}

// Returns the chunk URL when a reload can repair the failed load.
export async function findChunkToReload({
  error,
  pageUrl,
  fetch: fetcher = fetch,
}: FindChunkToReloadParams): Promise<string | undefined> {
  const match = error instanceof Error ? ASSET_URL_PATTERN.exec(error.message) : null
  if (match === null) {
    return undefined
  }
  const chunkUrl = new URL(match[0], pageUrl)
  if (chunkUrl.origin !== new URL(pageUrl).origin) {
    return undefined
  }
  try {
    const response = await fetcher(chunkUrl.href, {
      cache: 'no-store',
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    })
    await response.body?.cancel()
    const pageIsFromOldDeploy = response.status === 404
    const loadHitVersionSkew = response.ok
    return pageIsFromOldDeploy || loadHitVersionSkew ? chunkUrl.href : undefined
  } catch {
    return undefined
  }
}

export interface InstallMissingChunkReloadParams {
  target?: Pick<Window, 'addEventListener'>
  page?: Pick<Location, 'href' | 'reload'>
  fetch?: ChunkFetch
}

export function installMissingChunkReload({
  target = window,
  page = location,
  fetch: fetcher,
}: InstallMissingChunkReloadParams = {}): void {
  const reloadForMissingChunk = async (error: unknown) => {
    const chunkUrl = await findChunkToReload({error, pageUrl: page.href, fetch: fetcher})
    if (chunkUrl !== undefined && claimPageReload({assetUrl: chunkUrl})) {
      page.reload()
    }
  }
  target.addEventListener('vite:preloadError', (event) => {
    void reloadForMissingChunk(event.payload)
  })
}
