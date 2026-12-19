import {fileURLToPath} from 'node:url'
import {POSTHOG_PROXY_PREFIX, SENTRY_TUNNEL_ROUTE} from '@davidjfelix/observability'
import {sentryAstro} from '@sentry/astro/integration'
import type {AstroIntegration, HookParameters} from 'astro'

const SENTRY_CLIENT_INIT_PATH = fileURLToPath(new URL('sentry-client-init.ts', import.meta.url))

const POSTHOG_START_SCRIPT = `import {startPostHogInBrowser} from '@davidjfelix/observability-astro/browser'
startPostHogInBrowser()`

function sentrySourceMapOptions(env: NodeJS.ProcessEnv) {
  const {SENTRY_AUTH_TOKEN, SENTRY_ORG, SENTRY_PROJECT} = env
  return SENTRY_AUTH_TOKEN && SENTRY_ORG && SENTRY_PROJECT
    ? {org: SENTRY_ORG, project: SENTRY_PROJECT, authToken: SENTRY_AUTH_TOKEN}
    : {sourcemaps: {disable: true}}
}

/** The `astro:config:setup` parameters that the integration reads. */
export type ObservabilitySetupParams = Pick<
  HookParameters<'astro:config:setup'>,
  'injectRoute' | 'injectScript' | 'updateConfig'
>

/** The integration of {@link observability}. Its one hook reads only {@link ObservabilitySetupParams}. */
export interface ObservabilityIntegration extends AstroIntegration {
  hooks: {'astro:config:setup': (params: ObservabilitySetupParams) => void}
}

/**
 * The Astro integration that serves the Sentry relay at `SENTRY_TUNNEL_ROUTE` and the PostHog relay
 * under `POSTHOG_PROXY_PREFIX`, and starts both tools on each page.
 *
 * It reads the build environment when Astro loads the config. With `PUBLIC_SENTRY_DSN`, it adds
 * `@sentry/astro` with only its browser SDK, and that SDK uploads source maps when
 * `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and `SENTRY_PROJECT` are all set. With `PUBLIC_POSTHOG_KEY`, it
 * adds the PostHog start-up script to each page. A build with neither value has no SDK code.
 *
 * Astro's CSRF origin check can refuse the SDKs' POSTs to the relays, so the app must set
 * `security: {checkOrigin: false}`.
 */
export function observability(): ObservabilityIntegration {
  return {
    name: '@davidjfelix/observability-astro',
    hooks: {
      'astro:config:setup': ({injectRoute, injectScript, updateConfig}) => {
        injectRoute({
          pattern: SENTRY_TUNNEL_ROUTE,
          entrypoint: '@davidjfelix/observability-astro/sentry-relay-route',
          prerender: false,
        })
        injectRoute({
          pattern: `${POSTHOG_PROXY_PREFIX}/[...path]`,
          entrypoint: '@davidjfelix/observability-astro/posthog-relay-route',
          prerender: false,
        })
        updateConfig({
          integrations: [
            sentryAstro({
              enabled: {client: Boolean(process.env.PUBLIC_SENTRY_DSN?.trim()), server: false},
              clientInitPath: SENTRY_CLIENT_INIT_PATH,
              telemetry: false,
              ...sentrySourceMapOptions(process.env),
            }),
          ],
        })
        if (process.env.PUBLIC_POSTHOG_KEY?.trim()) {
          injectScript('page', POSTHOG_START_SCRIPT)
        }
      },
    },
  }
}
