import {startPostHog, startSentry} from '@davidjfelix/observability/browser'

/**
 * Starts Sentry once per page if the build has `PUBLIC_SENTRY_DSN`. The Sentry environment is
 * `PUBLIC_SENTRY_ENVIRONMENT`, or `production` if the build has none. The SDK loads in its own
 * chunk; if it does not load, Sentry does not start and there is no error.
 */
export function startSentryInBrowser(): void {
  // Astro replaces each value at build, so the bundler removes a branch whose value is empty.
  if (import.meta.env.PUBLIC_SENTRY_DSN) {
    const environment = import.meta.env.PUBLIC_SENTRY_ENVIRONMENT ?? 'production'
    void startSentry({
      dsn: import.meta.env.PUBLIC_SENTRY_DSN,
      loadSentry: () => import('@sentry/astro'),
      initSentry: (Sentry, options) => {
        Sentry.init({...options, environment, integrations: [Sentry.browserTracingIntegration()]})
      },
    })
  }
}

/**
 * Starts PostHog once per page if the build has `PUBLIC_POSTHOG_KEY`. The SDK loads in its own
 * chunk; if it does not load, PostHog does not start and there is no error.
 */
export function startPostHogInBrowser(): void {
  if (import.meta.env.PUBLIC_POSTHOG_KEY) {
    void startPostHog({
      key: import.meta.env.PUBLIC_POSTHOG_KEY,
      loadPostHog: () => import('posthog-js').then((module) => module.default),
    })
  }
}
