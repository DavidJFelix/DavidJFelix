import {claimPageReload} from './claim-page-reload'

// A lazy chunk does not load in two cases that a reload repairs:
// - A page that was open during a deploy asks for a chunk of the old deploy, and the server no
//   longer has it.
// - A deploy takes some seconds to get to all Cloudflare locations. In that time, a page from the
//   new deploy can ask for a new chunk at a location that still runs the old deploy (version skew).
// Vite sends `vite:preloadError` on `window` when a lazy chunk does not load.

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

// Returns the URL of the chunk if the server answers for it with a success or a 404. A success comes
// after the skew stops. It also comes when a chunk that the named chunk imports was missing, because
// the browser names only the first chunk of the import. A network error or any other status gives
// undefined, because a reload does not repair those.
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
    return response.ok || response.status === 404 ? chunkUrl.href : undefined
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
  target.addEventListener('vite:preloadError', (event) => {
    void findChunkToReload({error: event.payload, pageUrl: page.href, fetch: fetcher}).then(
      (chunkUrl) => {
        if (chunkUrl !== undefined && claimPageReload({assetUrl: chunkUrl})) {
          page.reload()
        }
      },
    )
  })
}
