### feat(observability): add the Nuxt adapter and move pkg.dog to it

`@davidjfelix/observability-nuxt` gives the Nitro handlers of the Sentry relay at `/bugs` and the
PostHog relay at `/diag`, and `startBrowserObservability(nuxtApp)` for a client plugin. The browser
start-up reads the public runtime config values `sentryDsn` and `posthogKey`, and the Sentry relay
reads `sentryDsn`. Each tool starts once per page, and a failed SDK download starts nothing and
shows no error.

pkg.dog uses it, and its copies of the two relays, their tests, and its config resolver are deleted.
Its `/bugs` route now forwards only to the project of its own DSN; before, it forwarded to any
Sentry project. With an empty DSN, the route answers 404. The app has no unit tests left, so its
test run passes with none.
