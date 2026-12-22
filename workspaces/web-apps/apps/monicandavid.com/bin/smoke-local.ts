/// <reference types="bun" />
// Pre-merge smoke gate: boots the production build and checks each route with the shared contract
// of @davidjfelix/smoke. The SvelteKit Cloudflare adapter writes the built worker to
// .cloudflare/output, and `vite preview` serves it in workerd with the settings from
// cloudflare.config.ts. The `smoke` task builds first.

import {runLocalSmoke, vitePreview} from '@davidjfelix/smoke/local'

process.exit(
  await runLocalSmoke({
    boot: vitePreview,
    port: 4385,
    routes: ['/'],
    buildOutput: '.cloudflare/output/v1/config.json',
  }),
)
