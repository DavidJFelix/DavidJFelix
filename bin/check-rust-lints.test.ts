import {expect, test} from 'bun:test'
import {
  checkManifest,
  checkMembership,
  findLintOverrides,
  findWildcardImports,
} from './check-rust-lints'

const MEMBER = '[package]\nname = "day1"\n\n[lints]\nworkspace = true\n'

test('code without lint attributes produces no findings', () => {
  const text = '#[derive(Debug)]\nstruct Allowance;\n\nfn allow(value: u8) -> u8 {\n    value\n}\n'
  expect(findLintOverrides({file: 'src/lib.rs', text})).toEqual([])
})

test('an outer allow attribute is flagged with its line', () => {
  const text = 'fn main() {}\n\n#[allow(clippy::unwrap_used)]\nfn parse() {}\n'
  const findings = findLintOverrides({file: 'src/main.rs', text})
  expect(findings).toHaveLength(1)
  expect(findings[0]).toStartWith('src/main.rs:3: inline #[allow(...)]')
})

test('an inner expect attribute is flagged', () => {
  const findings = findLintOverrides({
    file: 'src/lib.rs',
    text: '#![expect(dead_code, reason = "wip")]\n',
  })
  expect(findings).toHaveLength(1)
  expect(findings[0]).toContain('#[expect(...)]')
})

test('a warn attribute is flagged because it lowers a denied lint', () => {
  const findings = findLintOverrides({
    file: 'src/lib.rs',
    text: '#[warn(clippy::panic)]\nfn run() {}\n',
  })
  expect(findings).toHaveLength(1)
})

test('an allow inside cfg_attr is flagged, also across lines', () => {
  const oneLine = '#[cfg_attr(test, allow(clippy::indexing_slicing))]\nmod tests {}\n'
  const split =
    '#[cfg_attr(\n    test,\n    derive(Debug),\n    expect(clippy::panic)\n)]\nstruct Probe;\n'
  expect(findLintOverrides({file: 'src/a.rs', text: oneLine})).toHaveLength(1)
  const findings = findLintOverrides({file: 'src/b.rs', text: split})
  expect(findings).toHaveLength(1)
  expect(findings[0]).toStartWith('src/b.rs:1:')
})

test('attributes that only raise a lint level are not flagged', () => {
  const text =
    '#![forbid(unsafe_code)]\n#[deny(clippy::panic)]\n#[cfg_attr(test, derive(Debug))]\nstruct Probe;\n'
  expect(findLintOverrides({file: 'src/lib.rs', text})).toEqual([])
})

test('a crate that inherits the workspace lints produces no findings', () => {
  expect(checkManifest({file: 'day1/Cargo.toml', text: MEMBER})).toEqual([])
})

test('a crate without a lints table is flagged', () => {
  const findings = checkManifest({file: 'day1/Cargo.toml', text: '[package]\nname = "day1"\n'})
  expect(findings).toHaveLength(1)
  expect(findings[0]).toContain('missing `[lints] workspace = true`')
})

test('a crate that sets workspace = false is flagged', () => {
  const text = '[package]\nname = "day1"\n\n[lints]\nworkspace = false\n'
  expect(checkManifest({file: 'day1/Cargo.toml', text})).toHaveLength(1)
})

test('a crate that declares its own workspace is flagged', () => {
  const findings = checkManifest({file: 'day1/Cargo.toml', text: `${MEMBER}\n[workspace]\n`})
  expect(findings).toHaveLength(1)
  expect(findings[0]).toContain('declares its own [workspace]')
})

test('a manifest that is not TOML is flagged, not thrown on', () => {
  const findings = checkManifest({file: 'day1/Cargo.toml', text: '[package\n'})
  expect(findings).toHaveLength(1)
  expect(findings[0]).toContain('not valid TOML')
})

test('a tracked crate outside the workspace members is flagged', () => {
  const findings = checkMembership({
    manifests: ['day1/Cargo.toml', 'stray/Cargo.toml'],
    members: ['day1/Cargo.toml'],
  })
  expect(findings).toEqual([
    'stray/Cargo.toml: not a member of the root workspace -- add it to [workspace] members',
  ])
})

test('named imports produce no wildcard findings', () => {
  const text =
    'use std::collections::{BTreeMap, HashSet};\nuse super::{double, Dir};\n\n// use checked math here\nfn area(width: u8) -> u8 {\n    width * 2\n}\n'
  expect(findWildcardImports({file: 'src/lib.rs', text})).toEqual([])
})

test('a wildcard import is flagged, also in a test module and inside braces', () => {
  const text =
    'pub(crate) use std::io::prelude::*;\n\n#[cfg(test)]\nmod tests {\n    use super::*;\n    use std::collections::{\n        BTreeMap,\n        *,\n    };\n}\n'
  const findings = findWildcardImports({file: 'src/lib.rs', text})
  expect(findings.map((finding) => finding.split(': ')[0])).toEqual([
    'src/lib.rs:1',
    'src/lib.rs:5',
    'src/lib.rs:6',
  ])
})
