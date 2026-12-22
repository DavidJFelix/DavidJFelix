# @davidjfelix/observability-tanstack-start

The TanStack Start adapter of [`@davidjfelix/observability`](../observability/README.md). It turns
the Sentry relay and the PostHog relay into the `server` option of a file route, and it starts both
tools in the browser. An app has no relay or start-up code of its own.

| Export                                    | Use                                                                           |
| ----------------------------------------- | ----------------------------------------------------------------------------- |
| `sentryRelayServer`                       | The `server` option of the route at `SENTRY_TUNNEL_ROUTE` (`/bugs`)           |
| `postHogRelayServer`                      | The `server` option of the splat route under `POSTHOG_PROXY_PREFIX` (`/diag`) |
| `startBrowserObservability` (`./browser`) | Starts Sentry and PostHog in the browser                                      |

The Sentry relay forwards only to the project of `VITE_PUBLIC_SENTRY_DSN`. Vite inlines that value
at build, in the app. A build with no DSN has no Sentry relay: the route answers 404.

## Use in an app

Add `@davidjfelix/observability-tanstack-start` as a `workspace:*` dependency, and add two route
files.

```ts
// src/routes/bugs.ts
import {sentryRelayServer} from '@davidjfelix/observability-tanstack-start'
import {createFileRoute} from '@tanstack/react-router'

export const Route = createFileRoute('/bugs')({server: sentryRelayServer})
```

```ts
// src/routes/diag/$.ts
import {postHogRelayServer} from '@davidjfelix/observability-tanstack-start'
import {createFileRoute} from '@tanstack/react-router'

export const Route = createFileRoute('/diag/$')({server: postHogRelayServer})
```

Start both tools where the app makes its router, in the browser only:

```ts
// src/router.tsx
import {startBrowserObservability} from '@davidjfelix/observability-tanstack-start/browser'

if (!import.meta.env.SSR) {
  startBrowserObservability({router})
}
```

Sentry starts if the build has `VITE_PUBLIC_SENTRY_DSN`, and PostHog if it has
`VITE_PUBLIC_POSTHOG_KEY`. Vite inlines both values, so a build with no value has no SDK chunk for
that tool. Sentry names each page load and navigation by its route. The options `environment`
(default: the Vite mode), `beforeSend` and `beforeSendSpan` go to `Sentry.init`.

The app needs `@sentry/react` and `posthog-js` as dependencies.
