#!/usr/bin/env bun
// Run bevy_lint, the Bevy linter, over each crate of the root workspace that
// depends on Bevy. The output and the CI annotations are those of lint-rust.ts.
// bevy_lint is a rustc driver, so it runs only on the nightly toolchain that
// built it. The script gets the bevy_cli source at the pinned commit and
// installs the toolchain that its rust-toolchain.toml names. Then it builds
// the linter into target/bevy-lint/. A step that is already done does
// nothing. The lint levels are in [workspace.metadata.bevy_lint] in the root
// Cargo.toml.
//
// Entry point: `mise run lint:bevy`.

import {existsSync} from 'node:fs'
import {join} from 'node:path'
import {$, spawn} from 'bun'
import * as z from 'zod'
import {report} from './lint-rust'

// No bevy_lint release supports Bevy 0.20 yet, so the pin is a commit on main.
// Renovate moves `version` and `rev` together to each new lint-v* tag.
export const BEVY_LINT = {
  version: '0.7.0-dev',
  rev: 'faedd026f29c7a6e73a769b2fec3e32401c8e887',
}
const REPOSITORY = 'https://github.com/TheBevyFlock/bevy_cli.git'

const metadataSchema = z.object({
  target_directory: z.string(),
  packages: z.array(
    z.object({name: z.string(), dependencies: z.array(z.object({name: z.string()}))}),
  ),
})
export type Metadata = z.infer<typeof metadataSchema>

export function bevyCrates(metadata: Metadata): string[] {
  return metadata.packages
    .filter((crate) =>
      crate.dependencies.some((dependency) => /^bevy([-_]|$)/.test(dependency.name)),
    )
    .map((crate) => crate.name)
}

const toolchainSchema = z.object({
  toolchain: z.object({channel: z.string(), components: z.array(z.string()).default([])}),
})
export type Toolchain = z.infer<typeof toolchainSchema>['toolchain']

export function parseToolchain(text: string): Toolchain {
  return toolchainSchema.parse(Bun.TOML.parse(text)).toolchain
}

async function installLinter(root: string): Promise<string> {
  const source = join(root, 'source')
  if (!existsSync(join(source, 'rust-toolchain.toml'))) {
    await $`git init --quiet ${source}`
    await $`git -C ${source} fetch --quiet --depth=1 ${REPOSITORY} ${BEVY_LINT.rev}`
    await $`git -C ${source} checkout --quiet FETCH_HEAD`
  }
  const {channel, components} = parseToolchain(
    await Bun.file(join(source, 'rust-toolchain.toml')).text(),
  )
  const componentFlags = components.flatMap((component) => ['--component', component])
  await $`rustup toolchain install ${channel} --profile=minimal --no-self-update ${componentFlags}`
  const linter = join(root, 'bin', 'bevy_lint')
  if (!existsSync(linter)) {
    await $`rustup run ${channel} cargo install --locked --path ${join(source, 'bevy_lint')} --root ${root}`
  }
  const version = (await $`${linter} --version`.text()).trim()
  if (version !== `bevy_lint v${BEVY_LINT.version}`) {
    throw new Error(`${linter} is ${version}, but BEVY_LINT.version is ${BEVY_LINT.version}`)
  }
  return linter
}

if (import.meta.main) {
  const metadata = metadataSchema.parse(
    await $`cargo metadata --format-version=1 --no-deps --locked`.json(),
  )
  const crates = bevyCrates(metadata)
  if (crates.length === 0) {
    console.log('No crate of the workspace depends on Bevy.')
    process.exit(0)
  }
  const linter = await installLinter(join(metadata.target_directory, 'bevy-lint', BEVY_LINT.rev))
  const lint = spawn(
    [
      linter,
      // Nightly cargo reads [lints.cargo] only with this flag, and without it
      // warns once for each manifest.
      '-Zcargo-lints',
      ...crates.flatMap((crate) => ['--package', crate]),
      '--all-targets',
      '--all-features',
      '--locked',
      '--message-format=json-diagnostic-rendered-ansi',
    ],
    {stdout: 'pipe', stderr: 'inherit'},
  )
  const lines = (await new Response(lint.stdout).text()).split('\n')
  for (const line of report({lines, annotate: process.env.GITHUB_ACTIONS === 'true'})) {
    console.log(line)
  }
  process.exit(await lint.exited)
}
