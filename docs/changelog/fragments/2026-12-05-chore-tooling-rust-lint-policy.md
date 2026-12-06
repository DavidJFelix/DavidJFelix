### chore(tooling): deny sloppy Rust in every crate, tests included

Every Rust crate in the repo is now a member of the root Cargo workspace, with one `Cargo.lock`: the
Exercism crates and the Advent of Code crates for 2019, 2020, 2022, and 2026. `rust-toolchain.toml`
pins Rust 1.100.1 with clippy and rustfmt.

The root `Cargo.toml` holds the lint policy, and each crate inherits it with
`[lints] workspace = true`. It denies the clippy groups `correctness`, `complexity`, `suspicious`,
`style`, `perf`, `pedantic`, `nursery`, and `cargo`, and a chosen list of restriction lints: no
panics, no silent failures, no lossy casts, no debug leftovers, and one way to write common code. It
also denies the rustc lint groups, the rustc lints that warn by default, and cargo's manifest lints.
Only `similar_names` stays at warn, which is advisory. The root `clippy.toml` removes the test
exemptions of the no-panic lints.

No source file may override a lint inline. `mise run check:rust-lints` rejects `#[allow]`,
`#[expect]`, `#[warn]`, and their `cfg_attr` forms, and each crate that does not inherit the lint
tables. It also rejects each wildcard import, `use super::*` in tests included, so every name has a
named import. The new `CI rust` workflow runs rustfmt, that check, clippy, and the tests. Each
clippy finding also shows as an annotation on the PR's changed files, and a warning does not fail
the check. `linting.md` tells how to propose a change to the policy, and lists the lints that stay
off with the reason for each.

The existing crates pass with no override. The Exercism code that could panic or overflow now uses
checked or saturating arithmetic or returns an `Option`, and the tests assert on the returned
values. The 2026 templates return an error until a part is solved, instead of `todo!()`. Advent of
Code 2019 day 2 and 2022 day 9 solve no part yet. They are library crates now, so that their parsers
are public API and not dead code.
