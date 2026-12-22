# @davidjfelix/observability-sveltekit

The SvelteKit adapter of [`@davidjfelix/observability`](../observability/README.md). It turns the
Sentry relay and the PostHog relay into the `fallback` handler of an endpoint, and it starts both
tools in the browser. An app has no relay or start-up code of its own.

| Export                                    | Use                                                                          |
| ----------------------------------------- | ---------------------------------------------------------------------------- |
| `sentryRelayHandler`                      | The `fallback` of the endpoint at `/bugs` (`SENTRY_TUNNEL_ROUTE`)            |
| `postHogRelayHandler`                     | The `fallback` of the endpoint at `/diag/[...path]` (`POSTHOG_PROXY_PREFIX`) |
| `startBrowserObservability` (`./browser`) | Starts Sentry and PostHog in the browser                                     |

The Sentry relay forwards only POST envelopes for the project of `VITE_PUBLIC_SENTRY_DSN`. Vite
inlines that value at build, in the app. A build with no DSN has no Sentry relay: the endpoint
answers 404.

## Use in an app

Add `@davidjfelix/observability-sveltekit` as a `workspace:*` dependency, and add two endpoints.

```ts
// src/routes/bugs/+server.ts
export {sentryRelayHandler as fallback} from '@davidjfelix/observability-sveltekit'
```

```ts
// src/routes/diag/[...path]/+server.ts
export {postHogRelayHandler as fallback} from '@davidjfelix/observability-sveltekit'
```

Start both tools in the root layout. `onMount` runs in the browser only:

```svelte
<script lang="ts">
  import {startBrowserObservability} from '@davidjfelix/observability-sveltekit/browser'
  import {onMount} from 'svelte'

  onMount(() => {
    startBrowserObservability()
  })
</script>
```

Sentry starts with browser tracing if the build has `VITE_PUBLIC_SENTRY_DSN`, and PostHog if it has
`VITE_PUBLIC_POSTHOG_KEY`. Vite inlines both values, so a build with no value has no SDK chunk for
that tool. The option `environment` (default: the Vite mode) goes to `Sentry.init`.

The app needs `@sentry/browser` and `posthog-js` as dependencies.
