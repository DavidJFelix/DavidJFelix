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

const MAX_REDIRECTS = 5

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

// SvelteKit writes relative paths (`./_app/...`).
const CLIENT_ASSET = /(?:src|href)="((?:\.{1,2}\/|\/)[^"]*\.(?:js|css))"/g

/** The route to check, and how to fetch it. */
export interface CheckRouteParams {
  readonly base: string
  readonly route: string
  readonly fetch: SmokeFetch
  /** Sent with the page and with each client asset, and never to another origin. */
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
  const fetched = await fetchSameOrigin({url: new URL(route, base), fetch, headers})
  if ('problem' in fetched) {
    return `${route} -> ${fetched.problem}`
  }
  const {response: page, url: pageUrl} = fetched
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
  // `//host/x.js` and `/\host/x.js` both point to another origin.
  const assets = [...new Set(Array.from(html.matchAll(CLIENT_ASSET), ([, asset]) => asset))].filter(
    (asset) => new URL(asset, pageUrl).origin === pageUrl.origin,
  )
  if (assets.length === 0) {
    return `${route} -> names no client asset (.js or .css)`
  }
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
  const fetched = await fetchSameOrigin({url, fetch, headers})
  if ('problem' in fetched) {
    return fetched.problem
  }
  const {response: asset} = fetched
  await asset.body?.cancel()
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

/** The URL to fetch, how to fetch it, and the headers that must stay on its origin. */
export interface FetchSameOriginParams {
  readonly url: URL
  readonly fetch: SmokeFetch
  readonly headers?: Readonly<Record<string, string>>
}

/** The last response and its URL, or why the redirects stopped. */
export type SameOriginResult =
  | {readonly response: Response; readonly url: URL}
  | {readonly problem: string}

/**
 * Fetches a URL and follows its redirects only on the same origin, at most 5. `fetch` keeps custom
 * headers on a redirect to another origin, so such a redirect stops with a problem instead.
 *
 * @throws when a request fails or takes more than 15 seconds
 */
export async function fetchSameOrigin(params: FetchSameOriginParams): Promise<SameOriginResult> {
  return follow({...params, redirects: 0})
}

interface FollowParams extends FetchSameOriginParams {
  readonly redirects: number
}

async function follow({
  url,
  fetch,
  headers = {},
  redirects,
}: FollowParams): Promise<SameOriginResult> {
  const response = await fetch(url, {
    headers,
    redirect: 'manual',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  const location = response.headers.get('location')
  if (location === null || !REDIRECT_STATUSES.has(response.status)) {
    return {response, url}
  }
  await response.body?.cancel()
  const next = new URL(location, url)
  if (next.origin !== url.origin) {
    return {
      problem: next.hostname.endsWith(ACCESS_LOGIN_HOST_SUFFIX)
        ? ACCESS_LOGIN_DETAIL
        : `redirected to another origin, ${next.origin}`,
    }
  }
  if (redirects === MAX_REDIRECTS) {
    return {problem: `more than ${MAX_REDIRECTS} redirects`}
  }
  return follow({url: next, fetch, headers, redirects: redirects + 1})
}
