// Sends one error event to a Sentry project without the Sentry SDK. The DSN in the envelope header
// authenticates the request: https://develop.sentry.dev/sdk/foundations/envelopes/

export type SentryFetch = (url: URL, init: RequestInit) => Promise<Response>

export interface SentryEvent {
  // Sentry makes the first line the issue title.
  readonly message: string
  readonly environment: string
  readonly release: string | undefined
  readonly fingerprint: ReadonlyArray<string>
  readonly tags: Readonly<Record<string, string>>
  readonly extra: Readonly<Record<string, unknown>>
}

export interface SendSentryEventParams {
  readonly dsn: string
  readonly event: SentryEvent
  readonly fetch: SentryFetch
}

export type SendSentryEventResult = {readonly eventId: string} | {readonly problem: string}

const PROJECT_ID_PATH = /^\/(\d+)$/

function envelopeUrl(dsn: string): URL | undefined {
  if (!URL.canParse(dsn)) {
    return undefined
  }
  const url = new URL(dsn)
  const projectId = PROJECT_ID_PATH.exec(url.pathname)?.[1]
  const isHttp = url.protocol === 'https:' || url.protocol === 'http:'
  if (!isHttp || url.username === '' || !projectId) {
    return undefined
  }
  return new URL(`/api/${projectId}/envelope/`, url.origin)
}

interface EnvelopeParams {
  readonly dsn: string
  readonly eventId: string
  readonly event: SentryEvent
}

function envelope({dsn, eventId, event}: EnvelopeParams): string {
  const sentAt = new Date()
  return [
    {event_id: eventId, sent_at: sentAt.toISOString(), dsn},
    {type: 'event'},
    {
      event_id: eventId,
      timestamp: sentAt.getTime() / 1000,
      // Sentry records the sender IP as the user of a 'javascript' event.
      platform: 'node',
      level: 'error',
      // cSpell:words logentry -- the Sentry event field that holds a message
      logentry: {formatted: event.message},
      environment: event.environment,
      release: event.release,
      fingerprint: event.fingerprint,
      tags: event.tags,
      extra: event.extra,
    },
  ]
    .map((line) => JSON.stringify(line))
    .join('\n')
}

// Never throws, so a failed send cannot hide the failure that the event reports.
export async function sendSentryEvent({
  dsn,
  event,
  fetch,
}: SendSentryEventParams): Promise<SendSentryEventResult> {
  const url = envelopeUrl(dsn)
  if (!url) {
    return {problem: 'the DSN is not a Sentry DSN'}
  }
  const eventId = crypto.randomUUID().replaceAll('-', '')
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {'content-type': 'application/x-sentry-envelope'},
      body: envelope({dsn, eventId, event}),
      signal: AbortSignal.timeout(10_000),
    })
    return res.ok ? {eventId} : {problem: `Sentry answered HTTP ${res.status}`}
  } catch (err) {
    return {problem: err instanceof Error ? err.message : String(err)}
  }
}
