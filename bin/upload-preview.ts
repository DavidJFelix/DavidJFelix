#!/usr/bin/env bun
// The per-PR preview deploy for the apps in the shared matrix. It uploads a
// version that is NOT active, under the alias pr-<N>: `cf workers versions
// create --prebuilt` for the apps on cloudflare.config.ts, and `wrangler
// versions upload` for pkg.dog, which stays on wrangler.toml. The alias gives
// the deterministic preview URL `https://pr-<N>-<worker>.<subdomain>.workers.dev`.
// The upload does NOT apply triggers. So production routes and custom domains
// stay on the active version, and there is nothing to tear down. The script
// prints the URL to stdout. In Actions, it also appends `url=...` and
// `upload-id=...` to $GITHUB_OUTPUT for the steps that follow.
//
// The alias can serve the previous upload for a time after a new one. So each
// upload carries a static file with its own id, and bin/await-url-ready.ts
// waits until the alias serves that id.
//
// The alias makes the URL deterministic, so there is no random worker suffix to
// resolve, as there is for the Alchemy stage of f311x. The script reads the
// account subdomain from a *.workers.dev URL that the CLI prints, then builds
// the alias URL with bin/preview-url.ts. It needs no other secret or API call.
//
// Run from the app directory after the build: cf reads the worker name and the
// build mode from the Build Output, wrangler reads the app's wrangler.toml.
// WORKER_NAME must match that worker name.

import {randomUUID} from 'node:crypto'
import {appendFileSync, existsSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {previewUrl} from './preview-url'

// The CLI that uploads the app's versions (plan-affected-apps.ts `cli`).
export type PreviewCli = 'cf' | 'wrangler'

export const isPreviewCli = (value: string | undefined): value is PreviewCli =>
  value === 'cf' || value === 'wrangler'

export const UPLOAD_ID_FILE = 'preview-upload-id.txt'

// The directory, from the app's root, whose files each CLI uploads as static
// assets: the Build Output of cf, and Nitro's output for wrangler (pkg.dog).
export const ASSETS_DIRS: Readonly<Record<PreviewCli, string>> = {
  cf: '.cloudflare/output/v1/workers/default/assets',
  wrangler: '.output/public',
}

export interface WriteUploadIdParams {
  appDir: string
  cli: PreviewCli
  uploadId: string
}

export function writeUploadId({appDir, cli, uploadId}: WriteUploadIdParams): void {
  const assetsDir = join(appDir, ASSETS_DIRS[cli])
  if (!existsSync(assetsDir)) {
    throw new Error(`no static assets at ${assetsDir} -- build the app before the upload`)
  }
  writeFileSync(join(assetsDir, UPLOAD_ID_FILE), uploadId)
}

// Build the deterministic alias URL from the account subdomain that appears in
// any *.workers.dev URL the CLI printed. Exported so the parsing is unit-
// testable without credentials or a real upload.
export function parsePreviewUrl(
  output: string,
  {prNumber, workerName}: {prNumber: string; workerName: string},
): string {
  // workers.dev hosts are always `<label>.<subdomain>.workers.dev`; capture the
  // subdomain (the label before `.workers.dev`).
  const match = output.match(/https:\/\/[a-z0-9-]+\.([a-z0-9-]+)\.workers\.dev/i)
  if (!match) {
    throw new Error(
      'no *.workers.dev preview URL found in the upload output — are preview URLs enabled ' +
        '(`previewUrls`, and a workers.dev subdomain configured) for this worker?',
    )
  }
  return previewUrl({prNumber, workerName, subdomain: match[1]})
}

export interface UploadCommandParams {
  prNumber: string
  cli: PreviewCli
}

// The upload invocation. Exported so the shape is unit-testable without
// credentials or a real upload. `--prebuilt` uploads the Build Output of the
// build that ran before, in the mode that build recorded (the dev worker's for
// a `--mode dev` build).
export function uploadCommand({prNumber, cli}: UploadCommandParams): string[] {
  const alias = ['--preview-alias', `pr-${prNumber}`]
  if (cli === 'cf') {
    return ['bun', 'x', 'cf', 'workers', 'versions', 'create', '--prebuilt', ...alias]
  }
  return ['bun', 'x', 'wrangler', 'versions', 'upload', ...alias]
}

if (import.meta.main) {
  await main()
}

async function main(): Promise<void> {
  const prNumber = process.env.PR_NUMBER
  if (!prNumber || !/^\d+$/.test(prNumber)) {
    console.error('::error::PR_NUMBER must be set to the pull-request number')
    process.exit(1)
  }
  const workerName = process.env.WORKER_NAME
  if (!workerName) {
    console.error('::error::WORKER_NAME must be set to the worker name')
    process.exit(1)
  }
  const cli = process.env.PREVIEW_CLI
  if (!isPreviewCli(cli)) {
    console.error("::error::PREVIEW_CLI must be 'cf' or 'wrangler'")
    process.exit(1)
  }

  const uploadId = randomUUID()
  try {
    writeUploadId({appDir: process.cwd(), cli, uploadId})
  } catch (err) {
    console.error(`::error::${err instanceof Error ? err.message : String(err)}`)
    process.exit(1)
  }

  // Test seam: exercise the upload/parse path without credentials, e.g.
  // UPLOAD_PREVIEW_TEST_CMD='echo https://abc-app.acct.workers.dev'.
  const cmd = process.env.UPLOAD_PREVIEW_TEST_CMD?.split(' ') ?? uploadCommand({prNumber, cli})

  // cf prints its progress, the version URLs included, to stderr; wrangler
  // prints them to stdout. Read both and echo each into the job log.
  const proc = Bun.spawn({cmd, stdout: 'pipe', stderr: 'pipe'})
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ])
  process.stdout.write(stdout)
  process.stderr.write(stderr)
  const exitCode = await proc.exited
  if (exitCode !== 0) {
    console.error(`::error::the ${cli} version upload failed with exit code ${exitCode}`)
    process.exit(exitCode)
  }

  let url: string
  try {
    url = parsePreviewUrl(`${stdout}\n${stderr}`, {prNumber, workerName})
  } catch (err) {
    // A readable Actions annotation beats an uncaught bun stack trace. The most
    // likely cause is a worker without workers.dev Preview URLs enabled.
    console.error(`::error::${err instanceof Error ? err.message : String(err)}`)
    process.exit(1)
  }
  console.log(url)
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `url=${url}\nupload-id=${uploadId}\n`)
  }
}
