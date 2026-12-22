#!/usr/bin/env bun
// Enforce the parts of the Rust lint policy that the lint tables in the root
// Cargo.toml cannot enforce. Clippy's allow_attributes lint rejects #[allow],
// but not #[expect] or #[warn]. Clippy's wildcard_imports lint still allows
// `use super::*` in a test module. A crate without `[lints] workspace = true`
// gets none of the tables, so no lint in them can catch it. This gate checks
// four things:
// - no Rust source changes a lint level inline;
// - no Rust source has a wildcard import, so each name has a named import;
// - each crate manifest inherits the workspace lints and declares no
//   workspace of its own;
// - each tracked crate is a member of the root workspace.
//
// Entry point: `mise run check:rust-lints`.

import {readFileSync} from 'node:fs'
import {join, relative, resolve} from 'node:path'
import {$} from 'bun'
import * as z from 'zod'

// An attribute that lowers a lint level: #[allow(, #![expect(, #[warn(, and
// the same inside #[cfg_attr(<predicate>, ...)], also across lines.
const LINT_OVERRIDE = /#!?\[\s*(?:cfg_attr\s*\([^\]]*?\b)?(allow|expect|warn)\s*\(/g

export interface FindLintOverridesParams {
  file: string
  text: string
}

export function findLintOverrides({file, text}: FindLintOverridesParams): string[] {
  return [...text.matchAll(LINT_OVERRIDE)].map((match) => {
    const line = text.slice(0, match.index).split('\n').length
    return `${file}:${line}: inline #[${match[1]}(...)] changes a workspace lint level -- fix the code, or propose a change to the root Cargo.toml`
  })
}

// A `use` item, `pub` or not, with a `*` in its path or its braces, also
// across lines. It must start a line, so a comment that says "use" is safe.
const WILDCARD_IMPORT = /^[ \t]*(?:pub(?:\([^)]*\))?\s+)?use\s[^;]*\*/gm

export function findWildcardImports({file, text}: FindLintOverridesParams): string[] {
  return [...text.matchAll(WILDCARD_IMPORT)].map((match) => {
    const line = text.slice(0, match.index).split('\n').length
    return `${file}:${line}: wildcard import -- import each name by name`
  })
}

export interface CheckManifestParams {
  file: string
  text: string
}

const crateManifestSchema = z.object({
  lints: z.object({workspace: z.json().optional()}).optional(),
  workspace: z.json().optional(),
})

export function checkManifest({file, text}: CheckManifestParams): string[] {
  let data: unknown
  try {
    data = Bun.TOML.parse(text)
  } catch (error) {
    return [`${file}: not valid TOML -- ${String(error)}`]
  }
  const manifest = crateManifestSchema.parse(data)
  const findings: string[] = []
  if (manifest.workspace !== undefined) {
    findings.push(`${file}: declares its own [workspace] -- join the root workspace instead`)
  }
  if (manifest.lints?.workspace !== true) {
    findings.push(
      `${file}: missing \`[lints] workspace = true\` -- every crate inherits the root lint table`,
    )
  }
  return findings
}

export interface CheckMembershipParams {
  manifests: string[]
  members: string[]
}

export function checkMembership({manifests, members}: CheckMembershipParams): string[] {
  return manifests
    .filter((manifest) => !members.includes(manifest))
    .map(
      (manifest) =>
        `${manifest}: not a member of the root workspace -- add it to [workspace] members`,
    )
}

if (import.meta.main) {
  const repoRoot = resolve(import.meta.dir, '..')
  const tracked = (await $`git ls-files -- '*.rs' '*Cargo.toml'`.cwd(repoRoot).text()).split('\n')
  const sources = tracked.filter((file) => file.endsWith('.rs'))
  const manifests = tracked.filter((file) => file.endsWith('Cargo.toml') && file !== 'Cargo.toml')
  const metadata = z
    .object({packages: z.array(z.object({manifest_path: z.string()}))})
    .parse(await $`cargo metadata --no-deps --format-version 1 --locked`.cwd(repoRoot).json())
  const members = metadata.packages.map((pkg) => relative(repoRoot, pkg.manifest_path))
  const read = (file: string): string => readFileSync(join(repoRoot, file), 'utf8')
  const findings = [
    ...sources.flatMap((file) => findLintOverrides({file, text: read(file)})),
    ...sources.flatMap((file) => findWildcardImports({file, text: read(file)})),
    ...manifests.flatMap((file) => checkManifest({file, text: read(file)})),
    ...checkMembership({manifests, members}),
  ]
  if (findings.length > 0) {
    console.error(`check-rust-lints: ${findings.length} finding(s)`)
    for (const finding of findings) {
      console.error(`  ${finding}`)
    }
    process.exit(1)
  }
  console.log(`check-rust-lints: ok -- ${sources.length} sources, ${manifests.length} crates`)
}
