#!/usr/bin/env bun
// Deploys the release build in dist/ to the pull request's own Worker. In
// Actions, it writes `url` and `upload-id` to $GITHUB_OUTPUT. Needs PR_NUMBER,
// CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.

import {randomUUID} from 'node:crypto'
import {appendFileSync} from 'node:fs'
import {join} from 'node:path'
import {$} from 'bun'
import {UPLOAD_ID_FILE} from '../../../bin/upload-preview'
import {previewBucket, previewOf, previewUrl} from './preview'
import {dist, root, uploadGameFiles, wrangler} from './upload-game-files'

const {worker, prefix} = previewOf(process.env.PR_NUMBER)

// bin/await-url-ready.ts waits until the preview serves this id.
const uploadId = randomUUID()
await Bun.write(join(dist, UPLOAD_ID_FILE), uploadId)

await uploadGameFiles({bucket: previewBucket, prefix})
const deployed =
  await $`${wrangler} deploy --env=preview --name=${worker} --var=${`GAME_FILES_PREFIX:${prefix}`}`.cwd(
    root,
  )
const url = previewUrl({output: deployed.stdout.toString(), worker})
console.log(url)
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `url=${url}\nupload-id=${uploadId}\n`)
}
