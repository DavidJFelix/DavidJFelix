# Battleground (Bevy game)

A very simple battleground game written in Rust with [Bevy](https://bevy.org). It ships to the web
first, then to macOS and Windows as native apps.

## Status

**Tree demo** (2026-12-27). The game shows the world tree in 3D: a dirt hill, a stone wall with a
doorway, and a post. You fly around it. The web build deploys to battleground.davidjfelix.com, and
shows a loading screen while the wasm module downloads. `mise run run` opens the same demo in a
native window. The [tree README](../../../workspaces/battleground/crates/tree/README.md) has the
rules of the drawing.

## Stack

Bevy 0.20, Rust (pinned in the root `rust-toolchain.toml`), trunk for the wasm bundle, and a
Cloudflare Worker. The Worker serves the wasm module and the game assets from R2, and the page from
static assets. The crate is a member of the root Cargo workspace. Its release web build uses the
`wasm-release` profile in the root `Cargo.toml`.

## Roadmap

1. Web deploy (this setup): `ci-battleground` and `cd-deploy-battleground` in `.depot/workflows/`.
2. The world tree, with a different shape for each material: the tree demo.
3. Entity trees and physics.
4. Multiplayer and gameplay: Felix decides the rules of the battleground.
5. Native release builds for macOS and Windows: CI jobs on macOS and Windows runners that attach the
   binaries to a GitHub release.
