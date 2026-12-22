import {SENTRY_TUNNEL_ROUTE} from '@davidjfelix/observability'
import type {SeverityLevel} from '@sentry/cloudflare'
import {templateSiteUrl} from '@/lib/telemetry-scrub'

export interface ServerErrorReport {
  error: Error
  level: SeverityLevel
  fingerprint: string[]
}

export type CaptureServerError = (report: ServerErrorReport) => void

export interface ReportServerErrorResponseParams {
  request: Request
  response: Response
  captureServerError: CaptureServerError
}

// withSentry captures only thrown errors. A route that catches a failure and
// answers 5xx, such as the GitHub sign-in callback, is otherwise invisible in
// Sentry. The message has the route template of the path, such as
// `/diffs/$path`, and not the query. So one route and status make one issue,
// and no repository path or query value, such as an OAuth code, gets into the
// title. The console breadcrumbs of the request go with the event.
//
// The Sentry tunnel is not reported. Its 5xx means that Sentry ingest failed or
// did not answer in time. A report of that answer goes to the same Sentry that
// failed, and it is not a failure of this app.
//
// This does not report a request whose visitor disconnected. TanStack Start stops
// such a request with the abort reason and answers 500, but nobody receives
// that answer, and the route did not fail.
export function reportServerErrorResponse({
  request,
  response,
  captureServerError,
}: ReportServerErrorResponseParams): void {
  if (response.status < 500 || request.signal.aborted) {
    return
  }
  const {pathname, origin} = new URL(request.url)
  if (pathname === SENTRY_TUNNEL_ROUTE) {
    return
  }
  const route = templateSiteUrl({url: pathname, origin})
  const error = new Error(`${request.method} ${route} answered ${response.status}`)
  error.name = 'ServerErrorResponse'
  captureServerError({
    error,
    level: 'error',
    fingerprint: ['server-error-response', request.method, route, String(response.status)],
  })
}
