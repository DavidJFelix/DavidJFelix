/// <reference types="bun" />
// Pre-merge smoke gate: boots the production build and checks each route with the shared contract
// of @davidjfelix/smoke. With the @astrojs/cloudflare adapter, `astro preview` serves the built
// worker and its static assets in workerd. The `smoke` task builds first.

import {astroPreview, runLocalSmoke} from '@davidjfelix/smoke/local'

process.exit(
  await runLocalSmoke({
    boot: astroPreview,
    port: 4391,
    routes: ['/', '/blog'],
    buildOutput: '.cloudflare/output/v1/config.json',
  }),
)
