### refactor(web-apps): move the Astro and wrangler apps onto the shared smoke check

calendar-visualizer and davidjfelix.com (`astro preview`), and f311x and pkg.dog (`wrangler dev`)
now run their local smoke check through `@davidjfelix/smoke`, which gains the boots `astroPreview`
and `wranglerDev`. So every app with a local smoke check uses one runner and one contract. f311x's
post-deploy check uses the same route contract, and its chat check stays. The testing guide now
points to the package.
