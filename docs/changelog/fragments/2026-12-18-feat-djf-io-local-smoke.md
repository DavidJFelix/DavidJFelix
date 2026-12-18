### feat(djf.io): add the local smoke check

djf.io now has a `smoke` script and mise task like the other apps. It boots the production build
with `astro preview` and checks `/` and `/blog` with the contract of `@davidjfelix/smoke`. Before,
only its Playwright suite booted the build. The testing guide no longer names djf.io as the app with
no smoke script.
