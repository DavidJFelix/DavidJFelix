# Battleground (Bevy game)

A very simple battleground game written in Rust with [Bevy](https://bevy.org). It ships to the web
first, then to macOS and Windows as native apps.

## Status

**Placeholder** (2026-12-05). One square moves inside an arena with the W, A, S, D keys or the arrow
keys. The web build deploys to battleground.davidjfelix.com, and shows a loading screen while the
wasm module downloads.

## Stack

Bevy 0.20, Rust (pinned in the root `rust-toolchain.toml`), trunk for the wasm bundle, and a
Cloudflare Worker. The Worker serves the wasm module and the game assets from R2, and the page from
static assets. The crate is a member of the root Cargo workspace. Its release web build uses the
`wasm-release` profile in the root `Cargo.toml`.

## Roadmap

1. Web deploy (this setup): `ci-battleground` and `cd-deploy-battleground` in `.depot/workflows/`.
   `cd-preview-battleground` gives each pull request its own preview link.
2. Gameplay: Felix decides the rules of the battleground.
3. Native release builds for macOS and Windows: CI jobs on macOS and Windows runners that attach the
   binaries to a GitHub release.
