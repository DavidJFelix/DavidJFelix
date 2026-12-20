# @davidjfelix/observability-nuxt

The Nuxt adapter of [`@davidjfelix/observability`](../observability/README.md). It turns the Sentry
relay and the PostHog relay into Nitro server route handlers, and it starts both tools in the
browser. An app has no relay or start-up code of its own.

| Export                                    | Use                                                                          |
| ----------------------------------------- | ---------------------------------------------------------------------------- |
| `sentryRelayHandler`                      | The default export of `server/routes/bugs.ts` (`SENTRY_TUNNEL_ROUTE`)        |
| `postHogRelayHandler`                     | The default export of `server/routes/diag/[...].ts` (`POSTHOG_PROXY_PREFIX`) |
| `startBrowserObservability` (`./browser`) | Starts Sentry and PostHog in the browser, from a client plugin               |

The browser start-up reads the public runtime config values `sentryDsn` and `posthogKey`, and the
Sentry relay reads `sentryDsn`. The Sentry relay forwards only POST envelopes for the project of
`sentryDsn`. With an empty DSN, the route answers 404 and the browser loads no Sentry code.

## Use in an app

Add `@davidjfelix/observability-nuxt` as a `workspace:*` dependency, and set the two values in
`nuxt.config.ts`:

```ts
runtimeConfig: {
  public: {
    sentryDsn: process.env.NUXT_PUBLIC_SENTRY_DSN ?? '',
    posthogKey: process.env.NUXT_PUBLIC_POSTHOG_KEY ?? '',
  },
},
```

Add two server routes:

```ts
// server/routes/bugs.ts
export {sentryRelayHandler as default} from '@davidjfelix/observability-nuxt'
```

```ts
// server/routes/diag/[...].ts
export {postHogRelayHandler as default} from '@davidjfelix/observability-nuxt'
```

Start both tools in a client plugin. Nuxt reads the plugin's metadata only from a function written
in place, so pass one:

```ts
// app/plugins/observability.client.ts
import {startBrowserObservability} from '@davidjfelix/observability-nuxt/browser'
import {defineNuxtPlugin} from '#imports'

export default defineNuxtPlugin((nuxtApp) => {
  startBrowserObservability(nuxtApp)
})
```

Sentry starts with browser tracing, and its environment is the Vite mode. The app needs
`@sentry/browser` and `posthog-js` as dependencies.
