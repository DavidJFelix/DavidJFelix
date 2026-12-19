### feat(observability): add the Astro adapter and move djf.io to it

`@davidjfelix/observability-astro` is one Astro integration, `observability()`. It adds the Sentry
relay at `/bugs` and the PostHog relay at `/diag`, and it starts Sentry and PostHog on each page
when the build has a DSN or key. It also sets up `@sentry/astro`, with its source map upload, in
place of the setup in each app's config.

djf.io uses it, and its copies of the two relays, their tests, `sentry.client.config.ts`, and
`Analytics.astro` are deleted. Sentry now loads in its own chunk after the page starts, like
PostHog; if that download fails, the page skips Sentry and shows no error. The e2e test of `/bugs`
now expects 404, which the shared relay answers in a build with no DSN. djf.io turns Astro's CSRF
origin check back on: the SDKs post from the page's own origin, so the check lets them through.
