#!/usr/bin/env bun
// Deploys the release build in dist/ (`mise run build` first). The wasm module
// and assets/ go to R2 first, so the new index.html never points at a missing
// file. Then `wrangler deploy` uploads the page, its scripts, and the Worker.
// Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.

import {$} from 'bun'
import {root, uploadGameFiles, wrangler} from './upload-game-files'

// The bucket must match the top-level `r2_buckets` in wrangler.jsonc.
await uploadGameFiles({bucket: 'battleground-game-files', prefix: ''})
// The empty --env selects the live Worker, not `env.preview`.
await $`${wrangler} deploy --env=`.cwd(root)
