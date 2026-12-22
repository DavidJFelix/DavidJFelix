/// <reference types="bun" />
// Pre-merge smoke gate: boots the production build and checks each route with the shared contract
// of @davidjfelix/smoke. The Cloudflare Vite plugin makes `vite preview` serve the built worker in
// workerd, so each route runs the real render path. The `smoke` task builds first.

import {readdirSync, statSync} from 'node:fs'
import {join} from 'node:path'
import {runLocalSmoke, vitePreview} from '@davidjfelix/smoke/local'

const CLIENT_ASSETS_DIR = '.cloudflare/output/v1/workers/default/assets/assets'
// The largest client asset is the diffs worker, at about 1.3 MiB. An asset over this limit is most
// likely a worker that includes the shiki grammars again, for example after an update of
// @pierre/diffs.
const MAX_CLIENT_ASSET_BYTES = 2 * 1024 * 1024

async function findOversizedAssets(): Promise<string | null> {
  const oversized = readdirSync(CLIENT_ASSETS_DIR).filter(
    (name) => statSync(join(CLIENT_ASSETS_DIR, name)).size > MAX_CLIENT_ASSET_BYTES,
  )
  return oversized.length === 0
    ? null
    : `client assets are larger than 2 MiB: ${oversized.join(', ')}`
}

process.exit(
  await runLocalSmoke({
    boot: vitePreview,
    port: 4389,
    routes: ['/', '/diffs', '/inbox', '/flags'],
    buildOutput: '.cloudflare/output/v1/config.json',
    immutableAssets: true,
    checks: [{name: 'no client asset is larger than 2 MiB', run: findOversizedAssets}],
  }),
)
