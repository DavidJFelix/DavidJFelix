/// <reference types="bun" />
// Pre-merge smoke gate: boots the production build and checks each route with the shared contract
// of @davidjfelix/smoke. The Cloudflare Vite plugin makes `vite preview` serve the built worker
// (src/worker.ts) in workerd; every path but the relay routes falls through to the SPA assets.
// The `smoke` task builds first.

import {runLocalSmoke, vitePreview} from '@davidjfelix/smoke/local'

process.exit(
  await runLocalSmoke({
    boot: vitePreview,
    port: 4388,
    routes: ['/'],
    buildOutput: '.cloudflare/output/v1/config.json',
  }),
)
