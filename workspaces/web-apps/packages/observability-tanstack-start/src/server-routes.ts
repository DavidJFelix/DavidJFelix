import {relayToPostHog} from '@davidjfelix/observability/posthog'
import {relayToSentry} from '@davidjfelix/observability/sentry'

/** The part of the TanStack Start handler context that a relay reads. */
export interface RelayHandlerContext {
  request: Request
}

/** The `server` option of a TanStack Start file route that relays each request. */
export interface RelayServerRoute {
  handlers: {
    ANY: (context: RelayHandlerContext) => Promise<Response>
  }
}

/**
 * The `server` option of the file route at `SENTRY_TUNNEL_ROUTE`. It relays to the Sentry project of
 * `VITE_PUBLIC_SENTRY_DSN`, which Vite inlines at build. With no DSN, the route answers 404.
 */
export const sentryRelayServer: RelayServerRoute = {
  handlers: {
    ANY: ({request}) => relayToSentry(request, {dsn: import.meta.env.VITE_PUBLIC_SENTRY_DSN}),
  },
}

/** The `server` option of the splat file route under `POSTHOG_PROXY_PREFIX`. */
export const postHogRelayServer: RelayServerRoute = {
  handlers: {
    ANY: ({request}) => relayToPostHog(request),
  },
}
