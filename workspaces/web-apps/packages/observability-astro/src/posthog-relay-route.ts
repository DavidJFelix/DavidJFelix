import {relayToPostHog} from '@davidjfelix/observability/posthog'
import type {RelayRouteContext} from './sentry-relay-route'

/** Astro renders the route on demand, never at build. */
export const prerender = false

/** Relays each request under `POSTHOG_PROXY_PREFIX` to PostHog. */
export const ALL = ({request}: RelayRouteContext): Promise<Response> => relayToPostHog(request)
