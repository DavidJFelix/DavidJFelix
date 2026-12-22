/// <reference types="bun" />
// Pre-merge smoke gate: boots the built worker and checks each route with the shared contract of
// @davidjfelix/smoke. pkg.dog is Nuxt on Cloudflare (Nitro cloudflare_module). `nuxt preview` runs
// `wrangler dev` as a child, and a kill does not reach it, so the gate runs wrangler itself. The
// worker entry, the assets and the compatibility settings come from wrangler.toml. The `smoke` task
// builds first.

import {runLocalSmoke, wranglerDev} from '@davidjfelix/smoke/local'

process.exit(
  await runLocalSmoke({
    boot: (port) => wranglerDev({port}),
    port: 4387,
    routes: ['/'],
    buildOutput: '.output/server/index.mjs',
  }),
)
