### fix(pkg.dog): pass the Sentry and PostHog settings to the Nuxt build

The pkg.dog build reads its Sentry and PostHog settings from `NUXT_PUBLIC_SENTRY_DSN` and
`NUXT_PUBLIC_POSTHOG_KEY`. The production deploy set the two repository variables only under the
Astro (`PUBLIC_`) and Vite (`VITE_PUBLIC_`) names. So the deploy built the live site with both
settings empty, and the site sent nothing to Sentry or PostHog.

The `turbo build` step of the deploy now also sets the two Nuxt names from `SENTRY_DSN_PKG_DOG` and
`POSTHOG_KEY_PKG_DOG`. Turbo detects pkg.dog as a Nuxt app. So it passes the `NUXT_*` variables to
the build and puts them in the cache key. A cached build without the settings has a different cache
key, and the deploy does not use it. Previews still build without the settings.
