import {relayToPostHog} from '@davidjfelix/observability/posthog'
import {relayToSentry} from '@davidjfelix/observability/sentry'
import {defineEventHandler, toWebRequest} from 'h3'
import {useRuntimeConfig} from 'nitropack/runtime'
import {readConfigString} from './runtime-config'

/**
 * The handler of the server route at `SENTRY_TUNNEL_ROUTE`. It passes each request to the Sentry
 * relay, which forwards only POST envelopes for the project of the runtime config value
 * `public.sentryDsn`. With no DSN, the route answers 404.
 */
export const sentryRelayHandler = defineEventHandler((event) =>
  relayToSentry(toWebRequest(event), {
    dsn: readConfigString(useRuntimeConfig(event).public.sentryDsn),
  }),
)

/** The handler of the server route at `POSTHOG_PROXY_PREFIX` + `/[...]`. */
export const postHogRelayHandler = defineEventHandler((event) =>
  relayToPostHog(toWebRequest(event)),
)
