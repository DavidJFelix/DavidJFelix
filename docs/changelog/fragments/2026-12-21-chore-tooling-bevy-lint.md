### chore(tooling): Bevy's own lints run on the battleground game

`mise run lint:bevy` runs [bevy_lint](https://thebevyflock.github.io/bevy_cli/linter/) over each
crate that depends on Bevy, and the `CI rust` workflow runs it in a new `bevy-lint` job. No
bevy_lint release supports Bevy 0.20 yet, so `bin/lint-bevy.ts` pins a bevy_cli commit at 0.7.0-dev.
On the first run, the script installs the nightly toolchain that the commit names and builds the
linter into `target/bevy-lint/`. Renovate moves the pin to each new `lint-v*` tag, starting with
lint-v0.7.0.

The levels are in `[workspace.metadata.bevy_lint]` in the root `Cargo.toml`. Every lint group except
restriction is at deny. Each restriction lint is at deny too, except `update_schedule` and
`fixed_update_schedule`, which contradict each other. The game's `Player` component now derives
`Clone`, `Copy`, `Default`, and `Reflect`, and the app registers it for reflection.
