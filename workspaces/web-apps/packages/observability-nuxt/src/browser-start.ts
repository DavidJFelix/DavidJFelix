import {startPostHog, startSentry} from '@davidjfelix/observability/browser'
import {readConfigString} from './runtime-config'

/** The part of the Nuxt app that {@link startBrowserObservability} reads: its runtime config. */
export interface ObservabilityNuxtApp {
  $config: {public: Record<string, unknown>}
}

/**
 * Starts Sentry if the runtime config value `public.sentryDsn` is set, and PostHog if
 * `public.posthogKey` is set, each once per page and only in the browser. Call it with the Nuxt app
 * in the setup function of a client plugin. The Sentry environment is the Vite mode. Each SDK loads
 * in its own chunk only when its value is set. An SDK that does not load starts nothing and causes
 * no error.
 */
export function startBrowserObservability({$config}: ObservabilityNuxtApp): void {
  if (import.meta.env.SSR) {
    return
  }
  void startSentry({
    dsn: readConfigString($config.public.sentryDsn),
    loadSentry: () => import('@sentry/browser'),
    initSentry: (Sentry, options) => {
      Sentry.init({
        ...options,
        environment: import.meta.env.MODE,
        integrations: [Sentry.browserTracingIntegration()],
      })
    },
  })
  void startPostHog({
    key: readConfigString($config.public.posthogKey),
    loadPostHog: () => import('posthog-js').then((module) => module.default),
  })
}
