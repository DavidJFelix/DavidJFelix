import {defaultFetch, fetchWithinTimeLimit, type RelayFetch} from './upstream'

export type {RelayFetch} from './upstream'

// Sentry drops an event or a transaction item over 1 MiB:
// https://develop.sentry.dev/sdk/foundations/envelopes/#size-limits
const SENTRY_EVENT_BYTE_LIMIT = 1024 * 1024
const ENVELOPE_HEADER_LINES_BYTE_ALLOWANCE = 64 * 1024

/**
 * The largest envelope, in bytes, that {@link relayToSentry} forwards: one event or transaction at
 * Sentry's limit, plus its header lines. A larger body gets 413. Raise it before an app sends
 * attachments, replays or profiles, because Sentry accepts much larger items of those types.
 */
export const SENTRY_ENVELOPE_BYTE_LIMIT =
  SENTRY_EVENT_BYTE_LIMIT + ENVELOPE_HEADER_LINES_BYTE_ALLOWANCE

// Matches `o<org>.ingest.sentry.io` and the regional `o<org>.ingest.<region>.sentry.io`.
const SENTRY_INGEST_HOST = /^[a-z0-9-]+\.ingest\.(?:[a-z0-9-]+\.)?sentry\.io$/
const PROJECT_ID_PATH = /^\/(\d+)$/
const NEWLINE = 0x0a

interface SentryProject {
  readonly host: string
  readonly projectId: string
}

/** The options of {@link relayToSentry}. */
export interface RelayToSentryParams {
  /**
   * The public DSN of the app's own project. If it is not a Sentry ingest DSN, the relay forwards
   * nothing and answers 404.
   */
  dsn: string | undefined
  /** Replaces the global `fetch`, for example in a test. */
  fetch?: RelayFetch
}

/**
 * Forwards one envelope from the browser Sentry SDK, with the same bytes, to the Sentry project of
 * `dsn` and to no other project. It sends the client IP from `cf-connecting-ip` as
 * `x-forwarded-for`, and no other header of the request. If Sentry does not answer in 10 seconds,
 * the relay answers 504.
 */
export async function relayToSentry(
  request: Request,
  {dsn, fetch = defaultFetch}: RelayToSentryParams,
): Promise<Response> {
  const project = parseSentryDsn(dsn)
  if (!project) {
    return new Response(null, {status: 404})
  }
  if (request.method !== 'POST') {
    return new Response(null, {status: 405, headers: {allow: 'POST'}})
  }
  const envelope = await readEnvelopeWithinLimit(request)
  if (!envelope) {
    return new Response(null, {status: 413})
  }
  const envelopeProject = parseSentryDsn(readEnvelopeDsn(envelope))
  if (!envelopeProject) {
    return new Response(null, {status: 400})
  }
  const isOwnProject =
    envelopeProject.host === project.host && envelopeProject.projectId === project.projectId
  if (!isOwnProject) {
    return new Response(null, {status: 403})
  }
  return fetchWithinTimeLimit({
    fetch,
    url: `https://${project.host}/api/${project.projectId}/envelope/`,
    init: {method: 'POST', body: envelope, headers: sentryHeaders(request)},
  })
}

// Without the client IP, Sentry gives each browser event the IP of the Worker.
function sentryHeaders(request: Request): Headers {
  const headers = new Headers({'content-type': 'application/x-sentry-envelope'})
  const clientIp = request.headers.get('cf-connecting-ip')
  if (clientIp) {
    headers.set('x-forwarded-for', clientIp)
  }
  return headers
}

function parseSentryDsn(dsn: unknown): SentryProject | undefined {
  if (typeof dsn !== 'string' || !URL.canParse(dsn)) {
    return undefined
  }
  const url = new URL(dsn)
  const projectId = PROJECT_ID_PATH.exec(url.pathname)?.[1]
  const isIngestDsn =
    url.protocol === 'https:' && url.username !== '' && SENTRY_INGEST_HOST.test(url.hostname)
  if (!isIngestDsn || !projectId) {
    return undefined
  }
  return {host: url.hostname, projectId}
}

// Counts the bytes as they arrive, because a client can leave out Content-Length or send a false
// one.
async function readEnvelopeWithinLimit(
  request: Request,
): Promise<Uint8Array<ArrayBuffer> | undefined> {
  if (!request.body) {
    return new Uint8Array()
  }
  let byteCount = 0
  const counted = request.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        byteCount += chunk.byteLength
        if (byteCount > SENTRY_ENVELOPE_BYTE_LIMIT) {
          controller.error(new RangeError('The envelope is over the byte limit'))
          return
        }
        controller.enqueue(chunk)
      },
    }),
  )
  try {
    return new Uint8Array(await new Response(counted).arrayBuffer())
  } catch (error) {
    if (byteCount > SENTRY_ENVELOPE_BYTE_LIMIT) {
      return undefined
    }
    throw error
  }
}

// Decodes only the header line: the items after it can hold binary data.
function readEnvelopeDsn(envelope: Uint8Array): unknown {
  const newline = envelope.indexOf(NEWLINE)
  const headerLine = envelope.subarray(0, newline === -1 ? envelope.length : newline)
  try {
    const header: unknown = JSON.parse(new TextDecoder().decode(headerLine))
    return typeof header === 'object' && header !== null && 'dsn' in header ? header.dsn : undefined
  } catch {
    return undefined
  }
}
