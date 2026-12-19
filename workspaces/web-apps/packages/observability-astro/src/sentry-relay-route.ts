import {relayToSentry} from '@davidjfelix/observability/sentry'

/** The part of the Astro endpoint context that a relay reads. */
export interface RelayRouteContext {
  request: Request
}

/** Astro renders the route on demand, never at build. */
export const prerender = false

/**
 * Relays each request to the Sentry project of `PUBLIC_SENTRY_DSN`, which Astro inlines at build.
 * With no DSN, the route answers 404.
 */
export const ALL = ({request}: RelayRouteContext): Promise<Response> =>
  relayToSentry(request, {dsn: import.meta.env.PUBLIC_SENTRY_DSN})
