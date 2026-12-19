# @davidjfelix/observability-astro

The Astro adapter of [`@davidjfelix/observability`](../observability/README.md). One Astro
integration serves the Sentry relay and the PostHog relay, and starts both tools on each page. An
app has no relay or start-up code of its own.

| Export                  | Use                                                                   |
| ----------------------- | --------------------------------------------------------------------- |
| `observability`         | The Astro integration                                                 |
| `./browser`             | `startSentryInBrowser` and `startPostHogInBrowser`, which it adds     |
| `./sentry-relay-route`  | The endpoint at `SENTRY_TUNNEL_ROUTE` (`/bugs`) that it adds          |
| `./posthog-relay-route` | The endpoint under `POSTHOG_PROXY_PREFIX` (`/diag/[...path]`) it adds |

## Use in an app

Add `@davidjfelix/observability-astro` as a `workspace:*` dependency, and add the integration:

```js
// astro.config.mjs
import {observability} from '@davidjfelix/observability-astro'

export default defineConfig({
  adapter,
  // Astro's CSRF origin check can refuse the SDKs' POSTs to the relays.
  security: {checkOrigin: false},
  integrations: [observability()],
})
```

The integration reads the build environment when Astro loads the config:

- It always adds the two relay endpoints. They render on demand, so the app needs a server adapter.
  The Sentry relay forwards only to the project of `PUBLIC_SENTRY_DSN`, which Astro inlines at
  build. A build with no DSN has no Sentry relay: the route answers 404.
- With `PUBLIC_SENTRY_DSN`, it adds `@sentry/astro` with only its browser SDK, and starts Sentry on
  each page with browser tracing. The environment is `PUBLIC_SENTRY_ENVIRONMENT`, or `production`.
  Source maps upload when `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and `SENTRY_PROJECT` are all set.
- With `PUBLIC_POSTHOG_KEY`, it adds a script to each page that starts PostHog.

A build with no DSN and no key has no SDK code. Each SDK loads in its own chunk, and a tool whose
SDK does not load does not start and causes no error. The app needs `@sentry/astro`,
`@sentry/cloudflare` (for `@sentry/astro` with the Cloudflare adapter) and `posthog-js` as
dependencies.
