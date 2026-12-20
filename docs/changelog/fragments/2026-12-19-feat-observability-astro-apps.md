### feat(observability): move calendar-visualizer and davidjfelix.com to the Astro adapter

calendar-visualizer and davidjfelix.com now use the `observability()` integration of
`@davidjfelix/observability-astro`, as djf.io does. Their copies of the two relays, their tests,
`sentry.client.config.ts`, and the analytics component are deleted, and so is the Sentry setup in
each `astro.config.mjs`.

Sentry now loads in its own chunk after the page starts, and a failed Sentry or PostHog download no
longer causes an error. The e2e tests of `/bugs` now expect 404, which the shared relay answers in a
build with no DSN. davidjfelix.com has no unit tests left, so its Vitest run passes with no tests.

Both apps turn Astro's CSRF origin check back on, as djf.io does: the SDKs post from the page's own
origin, so the check lets them through.
