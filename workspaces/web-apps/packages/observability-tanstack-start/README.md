# @davidjfelix/observability-tanstack-start

The TanStack Start adapter of [`@davidjfelix/observability`](../observability/README.md). It turns
the Sentry relay and the PostHog relay into the `server` option of a file route, so that an app has
no relay code of its own.

| Export               | Use                                                                           |
| -------------------- | ----------------------------------------------------------------------------- |
| `sentryRelayServer`  | The `server` option of the route at `SENTRY_TUNNEL_ROUTE` (`/bugs`)           |
| `postHogRelayServer` | The `server` option of the splat route under `POSTHOG_PROXY_PREFIX` (`/diag`) |

The Sentry relay forwards only to the project of `VITE_PUBLIC_SENTRY_DSN`. Vite inlines that value
at build, in the app. A build with no DSN has no Sentry relay: the route answers 404.

## Use in an app

Add `@davidjfelix/observability` and `@davidjfelix/observability-tanstack-start` as `workspace:*`
dependencies, and add two route files.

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

The client code gives `SENTRY_TUNNEL_ROUTE` to the Sentry SDK as `tunnel`, and
`POSTHOG_PROXY_PREFIX` to the PostHog SDK in `api_host`. It imports both from
`@davidjfelix/observability`. That entry point has no relay code.
