import {startBrowserObservability} from '@davidjfelix/observability-tanstack-start/browser'
import {createRouter as createTanStackRouter} from '@tanstack/react-router'

import {installMissingChunkReload} from './lib/missing-chunk-reload'
import {scrubSentryEvent, scrubSentrySpan} from './lib/telemetry-scrub'
import {resolveSentryEnvironment} from './observability/config'
import {routerErrorOptions} from './router-error-options'
import {routeTree} from './routeTree.gen'

export function getRouter() {
  const router = createTanStackRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 0,
    ...routerErrorOptions,
  })

  // Browser-only: SSR builds dead-code-eliminate this, so the SDKs never enter
  // the worker bundle.
  if (!import.meta.env.SSR) {
    startBrowserObservability({
      router,
      environment: resolveSentryEnvironment(import.meta.env.VITE_PUBLIC_DEPLOY_ENV),
      beforeSend: (event) => scrubSentryEvent({event, origin: location.origin}),
      beforeSendSpan: (span) => scrubSentrySpan({span, origin: location.origin}),
    })
    installMissingChunkReload()
  }

  return router
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
