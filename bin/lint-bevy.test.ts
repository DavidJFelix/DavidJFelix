import {expect, test} from 'bun:test'
import {BEVY_LINT, type Metadata, bevyCrates, parseToolchain} from './lint-bevy'

const crate = (name: string, dependencies: string[]): Metadata['packages'][number] => ({
  name,
  dependencies: dependencies.map((dependency) => ({name: dependency})),
})

test('the crates that depend on bevy, or on a bevy_ or bevy- crate, get linted', () => {
  const metadata: Metadata = {
    target_directory: '/repo/target',
    packages: [
      crate('battleground', ['bevy']),
      crate('ecs-only', ['bevy_ecs']),
      crate('inspector', ['bevy-inspector']),
      crate('aoc-day1', ['num-traits']),
      crate('helpers', ['my-bevy-helpers']),
    ],
  }
  expect(bevyCrates(metadata)).toEqual(['battleground', 'ecs-only', 'inspector'])
})

test('the toolchain comes from the channel and components of rust-toolchain.toml', () => {
  const text =
    '[toolchain]\nchannel = "nightly-2026-05-28"\ncomponents = ["rustc-dev", "llvm-tools"]\n'
  expect(parseToolchain(text)).toEqual({
    channel: 'nightly-2026-05-28',
    components: ['rustc-dev', 'llvm-tools'],
  })
})

test('a rust-toolchain.toml without components needs none', () => {
  expect(parseToolchain('[toolchain]\nchannel = "nightly-2026-05-28"\n').components).toEqual([])
})

test('a rust-toolchain.toml without a channel is an error', () => {
  expect(() => parseToolchain('[toolchain]\ncomponents = []\n')).toThrow()
})

test('the pin is a full commit hash, which git can fetch by itself', () => {
  expect(BEVY_LINT.rev).toMatch(/^[0-9a-f]{40}$/)
})
