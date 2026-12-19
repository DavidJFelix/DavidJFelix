### feat(observability): start Sentry and PostHog in the browser from the shared packages

`@davidjfelix/observability` now also starts Sentry and PostHog in the browser, with the options
that each app copies today. The TanStack Start adapter gives this to an app as
`startBrowserObservability`, and revision.city uses it in place of its own copy.

Each tool still starts only when the build has its DSN or key, and a build with no value still has
no SDK chunk. Two things are new. Each tool starts at most once per page. If the SDK does not load,
for example because a content blocker stops the download, the app skips the tool and reports no
error.
