#!/usr/bin/env bun
// Deploys the release build in dist/ (`mise run build` first). The wasm module
// and assets/ go to R2 first, so the new index.html never points at a missing
// file. Then `wrangler deploy` uploads the page, its scripts, and the Worker.
// Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.

import {join} from 'node:path'
import {$, Glob} from 'bun'
import {cacheControl, gameFilePatterns, isGameFile} from './game-files'

// Must match `r2_buckets` in wrangler.jsonc.
const bucket = 'battleground-game-files'
const wrangler = ['bun', 'x', 'wrangler@4.169.0']
const root = join(import.meta.dir, '..')
const dist = join(root, 'dist')

$.cwd(root)

const created = await $`${wrangler} r2 bucket create ${bucket}`.nothrow().quiet()
const createOutput = `${created.stdout.toString()}${created.stderr.toString()}`
if (created.exitCode !== 0 && !/already exists/i.test(createOutput)) {
  console.error(createOutput)
  process.exit(1)
}

const gameFiles = [...new Glob('**/*').scanSync({cwd: dist})].filter(isGameFile)
if (!gameFiles.some((path) => path.endsWith('.wasm'))) {
  console.error('::error::dist/ has no wasm module. Run `mise run build` first.')
  process.exit(1)
}

const upload = async (path: string) => {
  const file = join(dist, path)
  await $`${wrangler} r2 object put ${`${bucket}/${path}`} --remote --file=${file} --content-type=${Bun.file(file).type} --cache-control=${cacheControl(path)}`.quiet()
  console.log(`R2: ${path}`)
}
await Promise.all(gameFiles.map(upload))

await Bun.write(join(dist, '.assetsignore'), `${gameFilePatterns.join('\n')}\n`)
await $`${wrangler} deploy`
