import {startPostHog, startSentry} from '@davidjfelix/observability/browser'
import type {BrowserOptions} from '@sentry/react'
import type {AnyRouter} from '@tanstack/react-router'

/** The options of {@link startBrowserObservability}. */
export interface StartBrowserObservabilityOptions {
  /** The app's router. Sentry names each page load and navigation by its route, not its URL. */
  router: AnyRouter
  /** The Sentry environment. The default is the Vite mode. */
  environment?: string
  /** Changes or drops each error event before Sentry sends it. */
  beforeSend?: BrowserOptions['beforeSend']
  /** Changes each span before Sentry sends it. */
  beforeSendSpan?: BrowserOptions['beforeSendSpan']
}

/**
 * Starts Sentry if the build has `VITE_PUBLIC_SENTRY_DSN`, and PostHog if it has
 * `VITE_PUBLIC_POSTHOG_KEY`, each once per page and only in the browser. Each SDK loads in its own
 * chunk, and a build with no value for a tool has no chunk for it. An SDK that does not load starts
 * nothing and causes no error.
 */
export function startBrowserObservability({
  router,
  environment = import.meta.env.MODE,
  beforeSend,
  beforeSendSpan,
}: StartBrowserObservabilityOptions): void {
  if (import.meta.env.SSR) {
    return
  }
  document.documentElement.dataset.previewUploadTest = '2'
  // Vite replaces each value at build, so the bundler removes a branch whose value is empty.
  if (import.meta.env.VITE_PUBLIC_SENTRY_DSN) {
    void startSentry({
      dsn: import.meta.env.VITE_PUBLIC_SENTRY_DSN,
      loadSentry: () => import('@sentry/react'),
      initSentry: (Sentry, options) => {
        Sentry.init({
          ...options,
          environment,
          integrations: [Sentry.tanstackRouterBrowserTracingIntegration(router)],
          beforeSend,
          beforeSendSpan,
        })
      },
    })
  }
  if (import.meta.env.VITE_PUBLIC_POSTHOG_KEY) {
    void startPostHog({
      key: import.meta.env.VITE_PUBLIC_POSTHOG_KEY,
      loadPostHog: () => import('posthog-js').then((module) => module.default),
    })
  }
}
