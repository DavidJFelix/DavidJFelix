// Keep "sentry" and "posthog" out of these paths, because a content blocker can match a path.

/** The path where the browser Sentry SDK sends its envelopes. Give it to the SDK as `tunnel`. */
export const SENTRY_TUNNEL_ROUTE = '/bugs'

/** The path prefix where the PostHog SDK sends its requests. Give it to the SDK in `api_host`. */
export const POSTHOG_PROXY_PREFIX = '/diag'
