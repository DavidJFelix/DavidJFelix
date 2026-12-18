### chore(web-apps): name the public build settings in turbo.json

The app builds put public settings into the bundle: the Sentry DSN, the PostHog key, the Sentry
environment, and the site URL, each under its framework's prefix (Astro `PUBLIC_`, Vite
`VITE_PUBLIC_`, Nuxt `NUXT_PUBLIC_`). The `build` task in `turbo.json` did not name them. They were
in the cache hash only because turbo infers each framework's prefix from the app's dependencies.
Turbo runs in strict environment mode, so the inference was also the only way that these values got
to the build. With `--framework-inference=false`, the build got no DSN and no key, and a changed
value gave the same hash.

The `build` task now lists the ten public names that the apps read from the environment. A dry run
with inference off now gives a new hash when one of them changes, for an Astro, a Vite, a SvelteKit
and a Nuxt app. With inference on, a changed value also gives a new hash, as before. CI shares no
turbo cache between jobs, so the deploys do not change.
