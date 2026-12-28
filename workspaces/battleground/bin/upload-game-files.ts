// Uploads the wasm module and assets/ from dist/ to an R2 bucket. The live
// deploy and the pull request previews both use it.

import {join} from 'node:path'
import {$, Glob} from 'bun'
import {cacheControl, gameFilePatterns, isGameFile} from './game-files'

export const wrangler = ['bun', 'x', 'wrangler@4.169.0'] as const

export const root = join(import.meta.dir, '..')
export const dist = join(root, 'dist')

export interface UploadGameFilesParams {
  readonly bucket: string
  // The folder in the bucket, with a slash at the end. Empty: the top level.
  readonly prefix: string
}

export async function uploadGameFiles({bucket, prefix}: UploadGameFilesParams): Promise<void> {
  const gameFiles = [...new Glob('**/*').scanSync({cwd: dist})].filter(isGameFile)
  if (!gameFiles.some((path) => path.endsWith('.wasm'))) {
    throw new Error('dist/ has no wasm module. Run `mise run build` first.')
  }

  const created = await $`${wrangler} r2 bucket create ${bucket}`.cwd(root).nothrow().quiet()
  const createOutput = `${created.stdout.toString()}${created.stderr.toString()}`
  if (created.exitCode !== 0 && !/already exists/i.test(createOutput)) {
    throw new Error(createOutput)
  }

  const upload = async (path: string) => {
    const file = join(dist, path)
    await $`${wrangler} r2 object put ${`${bucket}/${prefix}${path}`} --remote --file=${file} --content-type=${Bun.file(file).type} --cache-control=${cacheControl(path)}`
      .cwd(root)
      .quiet()
    console.log(`R2: ${prefix}${path}`)
  }
  await Promise.all(gameFiles.map(upload))

  await Bun.write(join(dist, '.assetsignore'), `${gameFilePatterns.join('\n')}\n`)
}
