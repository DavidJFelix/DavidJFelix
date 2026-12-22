#!/usr/bin/env bun
// Keep two runtime versions on one source each:
// - Every Cloudflare Worker uses COMPATIBILITY_DATE below, unless EXCEPTIONS
//   names its directory. A config that differs is a finding.
// - Node comes only from the mise pin in .config/mise.toml. A package.json
//   that declares `engines.node` is a finding.
//
// To move the date, change COMPATIBILITY_DATE, then run
// `mise run check:runtime-pins:fix` to write it into every config. The steps
// are in docs/contributing/tooling-standard.md.
//
// Entry point: `mise run check:runtime-pins`.

import {readFileSync, writeFileSync} from 'node:fs'
import {basename, dirname, join, resolve} from 'node:path'
import {$} from 'bun'
import * as z from 'zod'

export const COMPATIBILITY_DATE = '2026-12-01'

// Workers that stay on another date, keyed by the directory of their config.
// Give the reason in a comment beside each entry.
export const EXCEPTIONS: Record<string, string> = {}

// Files other than a Worker config that state a Worker's date. Alchemy
// deploys f311x from alchemy.run.ts. The f311x Playwright config runs under
// Node, which cannot import wrangler.toml.
export const MIRRORS: Record<string, RegExp> = {
  'workspaces/web-apps/apps/f311x/alchemy.run.ts': /compatibility:\s*\{\s*date:\s*'([^']*)'/g,
  'workspaces/web-apps/apps/f311x/playwright.config.ts': /const COMPAT_DATE = '([^']*)'/g,
}

// The Worker configs, by file name: cloudflare.config.ts for the apps that
// deploy with cf, a wrangler config for the rest. Each pattern reads a key at
// the start of its line, so a commented-out date is not read.
const CONFIG_PATTERNS: Record<string, RegExp> = {
  'cloudflare.config.ts': /^\s*compatibilityDate:\s*'([^']*)'/gm,
  'wrangler.toml': /^compatibility_date\s*=\s*"([^"]*)"/gm,
  'wrangler.json': /"compatibility_date"\s*:\s*"([^"]*)"/g,
  'wrangler.jsonc': /"compatibility_date"\s*:\s*"([^"]*)"/g,
}

export function datePattern(file: string): RegExp | undefined {
  return MIRRORS[file] ?? CONFIG_PATTERNS[basename(file)]
}

export function expectedDate(file: string): string {
  return EXCEPTIONS[dirname(file)] ?? COMPATIBILITY_DATE
}

export interface CheckDateParams {
  file: string
  text: string
  pattern: RegExp
  expected: string
}

export function checkDate({file, text, pattern, expected}: CheckDateParams): string[] {
  const dates = [...text.matchAll(pattern)].map((match) => match[1])
  if (dates.length !== 1) {
    return [`${file}: expected one compatibility date, found ${dates.length}`]
  }
  if (dates[0] !== expected) {
    return [
      `${file}: compatibility date ${dates[0]} is not ${expected} -- run \`mise run check:runtime-pins:fix\`, or add an exception in bin/check-runtime-pins.ts`,
    ]
  }
  return []
}

export interface WriteDateParams {
  text: string
  pattern: RegExp
  expected: string
}

export function writeDate({text, pattern, expected}: WriteDateParams): string {
  return text.replace(pattern, (match: string, date: string) => match.replace(date, expected))
}

export interface CheckEnginesParams {
  file: string
  text: string
}

const enginesManifestSchema = z.object({
  engines: z.object({node: z.json().optional()}).optional(),
})

export function checkEngines({file, text}: CheckEnginesParams): string[] {
  const manifest = enginesManifestSchema.parse(JSON.parse(text))
  if (manifest.engines?.node === undefined) {
    return []
  }
  return [
    `${file}: declares engines.node -- remove it, the Node version comes from .config/mise.toml`,
  ]
}

if (import.meta.main) {
  const repoRoot = resolve(import.meta.dir, '..')
  const write = process.argv.includes('--write')
  const tracked = (await $`git ls-files`.cwd(repoRoot).text()).split('\n')
  const configs = tracked.flatMap((file) => {
    const pattern = datePattern(file)
    return pattern === undefined ? [] : [{file, pattern, expected: expectedDate(file)}]
  })
  const manifests = tracked.filter((file) => basename(file) === 'package.json')
  const read = (file: string): string => readFileSync(join(repoRoot, file), 'utf8')
  if (write) {
    for (const {file, pattern, expected} of configs) {
      const text = read(file)
      const next = writeDate({text, pattern, expected})
      if (next !== text) {
        writeFileSync(join(repoRoot, file), next)
        console.log(`check-runtime-pins: wrote ${expected} to ${file}`)
      }
    }
  }
  const findings = [
    ...configs.flatMap((config) => checkDate({...config, text: read(config.file)})),
    ...manifests.flatMap((file) => checkEngines({file, text: read(file)})),
  ]
  if (findings.length > 0) {
    console.error(`check-runtime-pins: ${findings.length} finding(s)`)
    for (const finding of findings) {
      console.error(`  ${finding}`)
    }
    process.exit(1)
  }
  console.log(
    `check-runtime-pins: ok -- ${configs.length} Worker date files, ${manifests.length} package.json files`,
  )
}
