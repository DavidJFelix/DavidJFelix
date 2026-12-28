# Battleground

A very simple battleground game in Rust with [Bevy](https://bevy.org). Plan and roadmap:
[docs/projects/battleground/plan.md](../../docs/projects/battleground/plan.md).

## Develop

The crate is a member of the root Cargo workspace, so the root lint policy applies to it. rustup
reads the Rust version and the `wasm32-unknown-unknown` target from the root `rust-toolchain.toml`.
Trunk comes from `mise.toml`:

```sh
mise install
mise run dev    # web build with live reload on http://127.0.0.1:8080
mise run run    # native desktop window
mise run test   # Worker and deploy script tests (bun)
mise run build  # release web bundle in dist/
```

The Rust lints and tests run with the rest of the workspace: `mise run lint:rust`,
`mise run lint:bevy` (Bevy's own lints), and `mise run test:rust` from the repo root. On Linux, the
native build uses X11 only, without Wayland and gamepads, so it needs no system development
packages.

## What it shows

The game is a demo of the [world tree](crates/tree/README.md). It shows a small scene that does not
move: a dirt hill, a stone wall with a doorway, and a thin stone post. Each material has its own
shape, and blocks are bigger farther away. The web page and the desktop window are the same program.

- W, A, S, D fly. E goes up, Q goes down, and Shift is faster.
- Hold the left mouse button to look around.
- O shows the block outlines.

`src/drawing.rs` is a Bevy plugin that shows a tree. An entity with a `DrawnTree` gets one child
entity for each section of the drawing, which holds the meshes of that section. Bevy does not draw
the meshes that the camera does not see. When the camera moves, the plugin draws the sections that
changed in Bevy's background tasks. In a browser, those tasks run between two frames, so each task
stops after 4 ms. The old sections stay until all the new ones are ready.

## Contributing

bevy_lint (`mise run lint:bevy`) denies its lints for the whole workspace, except two that apply to
one module at a time. `update_schedule` rejects systems in `Update`, and `fixed_update_schedule`
rejects systems in `FixedUpdate`. Turn on `update_schedule` in a module that holds only physics or
simulation code. Turn on `fixed_update_schedule` in a module that holds only rendering code. Put the
deny at the top of the module file, for example `src/physics.rs`:

```rust
#![cfg_attr(bevy_lint, deny(bevy::update_schedule))]
```

The crate root (`src/main.rs`) must register the `bevy` lint tool once:

```rust
#![cfg_attr(bevy_lint, feature(register_tool), register_tool(bevy))]
```

Only bevy_lint sets `cfg(bevy_lint)`, so stable builds and clippy skip both attributes. A `deny`
raises a level and does not lower it, so the rule against inline lint overrides allows it.

## Deploy

`cd-deploy-battleground` deploys from `main` to battleground.davidjfelix.com with `mise run deploy`
(`bin/deploy.ts`):

1. The wasm module and everything under `dist/assets/` go to the R2 bucket
   `battleground-game-files`. A static asset on Cloudflare can be at most 25 MiB, and an R2 object
   has no such limit.
2. `wrangler deploy` uploads `index.html`, the scripts, and the Worker in `worker/index.ts`. The
   Worker serves the R2 files.

While the wasm module downloads, `index.html` shows a loading screen with a progress bar
(`loader.js`, a trunk initializer). To add game assets, put them in an `assets/` folder and copy it
into `dist/` with a `<link data-trunk rel="copy-dir" href="assets" />` in `index.html`.
