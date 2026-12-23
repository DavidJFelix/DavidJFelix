import {expect, test} from 'bun:test'
import {mkdirSync, mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {
  ASSETS_DIRS,
  isPreviewCli,
  parsePreviewUrl,
  uploadCommand,
  writeUploadId,
} from './upload-preview'

test('uploads the prebuilt Build Output as a non-active version under the pr alias with cf', () => {
  expect(uploadCommand({prNumber: '42', cli: 'cf'})).toEqual([
    'bun',
    'x',
    'cf',
    'workers',
    'versions',
    'create',
    '--prebuilt',
    '--preview-alias',
    'pr-42',
  ])
})

test('uploads a non-active version under the pr alias from the app wrangler.toml with wrangler', () => {
  expect(uploadCommand({prNumber: '7', cli: 'wrangler'})).toEqual([
    'bun',
    'x',
    'wrangler',
    'versions',
    'upload',
    '--preview-alias',
    'pr-7',
  ])
})

test('accepts only the two upload CLIs', () => {
  expect(isPreviewCli('cf')).toBe(true)
  expect(isPreviewCli('wrangler')).toBe(true)
  // The action passes its inputs through verbatim, and an unset input is ''.
  expect(isPreviewCli('')).toBe(false)
  expect(isPreviewCli(undefined)).toBe(false)
})

test.each(['cf', 'wrangler'] as const)(
  'writes the upload id beside the static assets that %s uploads',
  (cli) => {
    const appDir = mkdtempSync(join(tmpdir(), 'upload-preview-'))
    mkdirSync(join(appDir, ASSETS_DIRS[cli]), {recursive: true})

    writeUploadId({appDir, cli, uploadId: 'an-id'})

    expect(readFileSync(join(appDir, ASSETS_DIRS[cli], 'preview-upload-id.txt'), 'utf8')).toBe(
      'an-id',
    )
    rmSync(appDir, {recursive: true})
  },
)

test('refuses to write the upload id when the build left no static assets', () => {
  const appDir = mkdtempSync(join(tmpdir(), 'upload-preview-'))

  expect(() => {
    writeUploadId({appDir, cli: 'cf', uploadId: 'an-id'})
  }).toThrow(/no static assets/u)
  rmSync(appDir, {recursive: true})
})

test('constructs the alias URL from the subdomain in the version URLs that cf prints', () => {
  const output = [
    'Worker Version ID: 1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d',
    'Version Preview URL: https://1a2b3c4d-revision-city-dev.felixdj.workers.dev',
    'Version Preview Alias URL: https://pr-9-revision-city-dev.felixdj.workers.dev',
    '',
  ].join('\n')

  expect(parsePreviewUrl(output, {prNumber: '9', workerName: 'revision-city-dev'})).toBe(
    'https://pr-9-revision-city-dev.felixdj.workers.dev/',
  )
})

test('constructs the deterministic alias URL from the subdomain wrangler printed', () => {
  const stdout = [
    'Total Upload: 12.34 KiB / gzip: 4.56 KiB',
    'Worker Version ID: 1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d',
    'Version Preview URL: https://1a2b3c4d-calendar-visualizer.felixdj.workers.dev',
    '',
  ].join('\n')

  expect(parsePreviewUrl(stdout, {prNumber: '42', workerName: 'calendar-visualizer'})).toBe(
    'https://pr-42-calendar-visualizer.felixdj.workers.dev/',
  )
})

test('uses the requested worker name, not the one in the printed version URL', () => {
  // The printed URL carries a version-id prefix; we always rebuild from the
  // alias + the worker name we were given, so a different worker name wins.
  const stdout = 'Version Preview URL: https://deadbeef-djf-io.felixdj.workers.dev\n'
  expect(parsePreviewUrl(stdout, {prNumber: '7', workerName: 'djf-io'})).toBe(
    'https://pr-7-djf-io.felixdj.workers.dev/',
  )
})

test('reads the subdomain from any workers.dev URL in the output', () => {
  const stdout = 'deployed at https://ravrun.someacct.workers.dev among other lines\n'
  expect(parsePreviewUrl(stdout, {prNumber: '1', workerName: 'ravrun'})).toBe(
    'https://pr-1-ravrun.someacct.workers.dev/',
  )
})

test.each(['djf-io', 'revision-city-dev', 'pkg-dog'])(
  'the URL for worker %s is the alias URL that cf prints',
  (workerName) => {
    const aliasUrl = `https://pr-12-${workerName}.felixdj.workers.dev`
    const output = `Version Preview Alias URL: ${aliasUrl}\n`

    expect(parsePreviewUrl(output, {prNumber: '12', workerName})).toBe(`${aliasUrl}/`)
  },
)

test.each([
  ['an empty output', ''],
  ['a workers.dev host with no subdomain', 'Preview: https://ravrun.workers.dev\n'],
  ['a plain http URL', 'Preview: http://abc-ravrun.felixdj.workers.dev\n'],
  ['a URL on another domain', 'Preview: https://abc-ravrun.felixdj.example.dev\n'],
  ['a host cut before the domain', 'Preview: https://abc-ravrun.felixdj.workers\n'],
])('throws on %s', (_case, output) => {
  expect(() => parsePreviewUrl(output, {prNumber: '3', workerName: 'ravrun'})).toThrow(
    /previewUrls/,
  )
})

test('throws when no preview URL is present (preview URLs not enabled)', () => {
  const stdout = 'Uploaded version but no preview URL was generated.\n'
  expect(() => parsePreviewUrl(stdout, {prNumber: '3', workerName: 'onvibes'})).toThrow(
    /previewUrls/,
  )
})
