import {POSTHOG_PROXY_PREFIX} from './routes'
import {defaultFetch, fetchWithinTimeLimit, type RelayFetch} from './upstream'

export type {RelayFetch} from './upstream'

/**
 * The largest request body, in bytes, that {@link relayToPostHog} forwards. A larger body gets 413.
 * PostHog takes a capture request body under 20 MB: https://posthog.com/docs/api/capture
 */
export const POSTHOG_BODY_BYTE_LIMIT = 20_000_000

const US_INGESTION_HOST = 'us.i.posthog.com'
const US_ASSETS_HOST = 'us-assets.i.posthog.com'
// posthog-js loads its bundle and remote config from the assets host.
const ASSET_PATH_PREFIXES = ['/static/', '/array/']

// Node's fetch needs `duplex` to send a stream body, and lib.dom does not declare it.
interface StreamingRequestInit extends RequestInit {
  duplex: 'half'
}

/** The options of {@link relayToPostHog}. */
export interface RelayToPostHogOptions {
  /** Replaces the global `fetch`, for example in a test. */
  fetch?: RelayFetch
}

/**
 * Forwards one request under {@link POSTHOG_PROXY_PREFIX} to PostHog US Cloud, without the site
 * cookies. Each answer has no `set-cookie` and has `content-security-policy: sandbox`. If PostHog
 * does not answer in 10 seconds, the relay answers 504.
 */
export async function relayToPostHog(
  request: Request,
  {fetch = defaultFetch}: RelayToPostHogOptions = {},
): Promise<Response> {
  return sandbox(await forwardToPostHog(request, fetch))
}

async function forwardToPostHog(request: Request, fetch: RelayFetch): Promise<Response> {
  const declaredLength = request.headers.get('content-length')
  if (Number(declaredLength) > POSTHOG_BODY_BYTE_LIMIT) {
    return new Response(null, {status: 413})
  }
  const url = postHogUrl(request.url)
  const init: StreamingRequestInit = {
    method: request.method,
    headers: postHogHeaders(request),
    body: request.body,
    redirect: request.redirect,
    duplex: 'half',
  }
  // HTTP framing makes a declared Content-Length the true length. The original body keeps it.
  if (!request.body || declaredLength !== null) {
    return fetchWithinTimeLimit({fetch, url, init})
  }
  const upload = limitUpload(request.body)
  try {
    return await fetchWithinTimeLimit({
      fetch,
      url,
      init: {...init, body: upload.body, signal: upload.overLimit},
    })
  } catch (error) {
    if (upload.overLimit.aborted) {
      return new Response(null, {status: 413})
    }
    throw error
  }
}

interface LimitedUpload {
  readonly body: ReadableStream<Uint8Array>
  readonly overLimit: AbortSignal
}

// Do not fail the stream at the limit: workerd then ends the upload as a complete body.
function limitUpload(body: ReadableStream<Uint8Array>): LimitedUpload {
  const overLimit = new AbortController()
  let byteCount = 0
  const limited = body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        byteCount += chunk.byteLength
        if (byteCount > POSTHOG_BODY_BYTE_LIMIT) {
          overLimit.abort(new RangeError('The body is over the byte limit'))
          return new Promise<void>(() => {})
        }
        controller.enqueue(chunk)
        return undefined
      },
    }),
  )
  return {body: limited, overLimit: overLimit.signal}
}

function postHogUrl(requestUrl: string): string {
  const url = new URL(requestUrl)
  const pathname = url.pathname.slice(POSTHOG_PROXY_PREFIX.length) || '/'
  const isAsset = ASSET_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix))
  url.protocol = 'https:'
  url.hostname = isAsset ? US_ASSETS_HOST : US_INGESTION_HOST
  url.port = ''
  url.pathname = pathname
  return url.href
}

const CREDENTIAL_HEADERS = new Set(['cookie', 'authorization', 'proxy-authorization'])
// Cloudflare Access adds the visitor's sign-in token to each request in a header with this prefix.
const ACCESS_HEADER_PREFIX = 'cf-access-'

function isCredentialHeader(name: string): boolean {
  return CREDENTIAL_HEADERS.has(name) || name.startsWith(ACCESS_HEADER_PREFIX)
}

// A visitor can write these headers. Only `cf-connecting-ip`, which Cloudflare sets, is the client IP.
const CLIENT_ADDRESS_HEADERS = new Set(['forwarded', 'x-real-ip', 'true-client-ip'])
const FORWARDED_HEADER_PREFIX = 'x-forwarded-'

function isClientAddressHeader(name: string): boolean {
  return CLIENT_ADDRESS_HEADERS.has(name) || name.startsWith(FORWARDED_HEADER_PREFIX)
}

// The client IP lets PostHog find the visitor's location instead of the Cloudflare data center.
function postHogHeaders(request: Request): Headers {
  const headers = new Headers(
    [...request.headers].filter(
      ([name]) => !isCredentialHeader(name) && !isClientAddressHeader(name),
    ),
  )
  const clientIp = request.headers.get('cf-connecting-ip')
  if (clientIp) {
    headers.set('x-forwarded-for', clientIp)
  }
  return headers
}

// Analytics here use no cookies. The sandbox gives an opaque origin to an answer that a browser
// opens as a page. That page then cannot read the session or call the app as the visitor.
function sandbox(response: Response): Response {
  const headers = new Headers(response.headers)
  headers.delete('set-cookie')
  headers.set('content-security-policy', 'sandbox')
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}
