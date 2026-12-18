### feat(djf.io): add the local smoke check and check production after deploy

djf.io now has a `smoke` script and mise task like the other apps. It boots the production build
with `astro preview` and checks `/` and `/blog` with the contract of `@davidjfelix/smoke`. Before,
only its Playwright suite booted the build. The testing guide no longer names djf.io as the app with
no smoke script.

djf.io's `cloudflare.config.ts` now names its domains, djf.io and www.djf.io, which were set only in
the dashboard. Each deploy now sets the worker's domains to that list, and preview URLs stay on for
the PR previews. With the domain in the config, the registry gives djf.io its production address, so
the deploy checks https://djf.io after each production deploy.
