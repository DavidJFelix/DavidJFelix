import {startBrowserObservability} from '@davidjfelix/observability-tanstack-start/browser'
import {createRouter as createTanStackRouter} from '@tanstack/react-router'
import {routeTree} from './routeTree.gen'

export function getRouter() {
  const router = createTanStackRouter({
    routeTree,
    defaultPreload: 'intent',
  })

  // The browser and the build-time shell prerender share this module, so the
  // guard starts the tools in the browser only.
  if (typeof document !== 'undefined') {
    startBrowserObservability({router})
  }

  return router
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
