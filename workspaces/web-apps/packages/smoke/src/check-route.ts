/** The `fetch` that a check uses, so that a test can give a fake one. */
export type SmokeFetch = (url: URL, init: RequestInit) => Promise<Response>

/** A page that names this dev entry is a dev-mode build, which never hydrates in production. */
export const DEV_ENTRY = 'virtual:tanstack-start-dev-client-entry'

// cSpell:words cloudflareaccess -- the hostname every Access login page lives under
const ACCESS_LOGIN_HOST_SUFFIX = '.cloudflareaccess.com'

const ACCESS_LOGIN_DETAIL =
  'redirected to the Cloudflare Access login page (the host is behind Access; ' +
  'set CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET to a service token it accepts)'

const REQUEST_TIMEOUT_MS = 15_000

// SvelteKit writes relative paths (`./_app/...`); a path that starts with `//` is another origin.
const SAME_ORIGIN_CLIENT_ASSET = /(?:src|href)="((?:\.{1,2}\/|\/(?!\/))[^"]*\.(?:js|css))"/g

/** The route to check, and how to fetch it. */
export interface CheckRouteParams {
  readonly base: string
  readonly route: string
  readonly fetch: SmokeFetch
  /** Sent with the page and with each client asset. */
  readonly headers?: Readonly<Record<string, string>>
  /** Require `immutable` in the Cache-Control of each client asset. */
  readonly immutableAssets?: boolean
}

/**
 * Checks that a route serves a complete production page and that every client asset it names
 * serves too.
 *
 * @returns the problem, or null when the route passes
 */
export async function checkRoute({
  base,
  route,
  fetch,
  headers = {},
  immutableAssets = false,
}: CheckRouteParams): Promise<string | null> {
  const url = new URL(route, base)
  const page = await fetch(url, {headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)})
  const redirect = otherOrigin(url, page)
  if (redirect !== null) {
    return `${route} -> ${redirect}`
  }
  if (!page.ok) {
    return `${route} -> HTTP ${page.status}`
  }
  const html = await page.text()
  if (!/<\/html>/i.test(html)) {
    return `${route} -> response is not a complete HTML document`
  }
  if (html.includes(DEV_ENTRY)) {
    return `${route} -> serves a dev-mode bundle (dev virtual entry present)`
  }
  const assets = [
    ...new Set(Array.from(html.matchAll(SAME_ORIGIN_CLIENT_ASSET), ([, asset]) => asset)),
  ]
  if (assets.length === 0) {
    return `${route} -> names no client asset (.js or .css)`
  }
  // A same-origin redirect can move the page, and a relative path resolves from where it loaded.
  const pageUrl = page.url === '' ? url : new URL(page.url)
  const problems = await Promise.all(
    assets.map(async (asset) => {
      const problem = await checkAsset({
        url: new URL(asset, pageUrl),
        fetch,
        headers,
        immutableAssets,
      })
      return problem === null ? null : `${route} asset ${asset} -> ${problem}`
    }),
  )
  return problems.find((problem) => problem !== null) ?? null
}

interface CheckAssetParams {
  readonly url: URL
  readonly fetch: SmokeFetch
  readonly headers: Readonly<Record<string, string>>
  readonly immutableAssets: boolean
}

async function checkAsset({
  url,
  fetch,
  headers,
  immutableAssets,
}: CheckAssetParams): Promise<string | null> {
  const asset = await fetch(url, {headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)})
  await asset.body?.cancel()
  const redirect = otherOrigin(url, asset)
  if (redirect !== null) {
    return redirect
  }
  if (!asset.ok) {
    return `HTTP ${asset.status}`
  }
  // A single-page app or a catch-all route answers a missing file with its HTML page and 200.
  if (asset.headers.get('content-type')?.includes('text/html')) {
    return 'answers with an HTML page, not the file'
  }
  if (immutableAssets && !asset.headers.get('cache-control')?.includes('immutable')) {
    return 'no immutable Cache-Control (check public/_headers)'
  }
  return null
}

function otherOrigin(requested: URL, response: Pick<Response, 'url'>): string | null {
  if (response.url === '' || new URL(response.url).origin === requested.origin) {
    return null
  }
  const landed = new URL(response.url)
  if (landed.hostname.endsWith(ACCESS_LOGIN_HOST_SUFFIX)) {
    return ACCESS_LOGIN_DETAIL
  }
  return `redirected to another origin, ${landed.origin}`
}
