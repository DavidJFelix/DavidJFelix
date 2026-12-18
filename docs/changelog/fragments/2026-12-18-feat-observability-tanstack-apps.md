### feat(observability): move five TanStack Start apps to the shared relays and start-up

f311x, forzamonica.com, onvibes.org, ravrun, and startchi.com now serve `/bugs` and `/diag` through
`@davidjfelix/observability-tanstack-start`, and they start Sentry and PostHog in the browser with
its `startBrowserObservability`. Each app's copy of the two relays, their tests, and its browser
start-up code are deleted.

Sentry in these apps now names each page load after its route pattern, not its URL, because the
adapter uses the TanStack Router tracing integration. f311x had a start-up copy that nothing called;
it now starts both tools when its build has a DSN or key. onvibes.org's e2e test of `/bugs` now
expects 404, which the shared relay answers in a build with no DSN.
