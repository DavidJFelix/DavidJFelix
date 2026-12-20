### feat(observability): add the SvelteKit adapter and move monicandavid.com to it

`@davidjfelix/observability-sveltekit` gives the `fallback` handlers of the Sentry relay at `/bugs`
and the PostHog relay at `/diag`, and `startBrowserObservability()`, which starts Sentry and PostHog
in the browser when the build has a DSN or key. Each tool starts once per page, and a failed SDK
download starts nothing and shows no error.

monicandavid.com uses it, and its copies of the two relays, their tests, and its start-up code are
deleted. Its `/bugs` endpoint now answers 404 in a build with no DSN. `uuidV7` sets its version and
variant bits through a `DataView`: its `?? 0` fallbacks never ran, and without the relay tests they
took branch coverage below the 90% gate.
