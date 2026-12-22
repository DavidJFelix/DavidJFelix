import {relayToPostHog} from '@davidjfelix/observability/posthog'
import {relayToSentry} from '@davidjfelix/observability/sentry'

/** The part of the SvelteKit request event that a relay reads. */
export interface RelayRequestEvent {
  request: Request
}

/** A SvelteKit request handler that passes the request to a relay. */
export type RelayRequestHandler = (event: RelayRequestEvent) => Promise<Response>

/**
 * The `fallback` handler of the endpoint at `SENTRY_TUNNEL_ROUTE`. It passes each request to the
 * Sentry relay, which forwards only POST envelopes for the project of `VITE_PUBLIC_SENTRY_DSN`. Vite
 * inlines that value at build. With no DSN, the endpoint answers 404.
 */
export const sentryRelayHandler: RelayRequestHandler = ({request}) =>
  relayToSentry(request, {dsn: import.meta.env.VITE_PUBLIC_SENTRY_DSN})

/** The `fallback` handler of the endpoint at `POSTHOG_PROXY_PREFIX` + `/[...path]`. */
export const postHogRelayHandler: RelayRequestHandler = ({request}) => relayToPostHog(request)
