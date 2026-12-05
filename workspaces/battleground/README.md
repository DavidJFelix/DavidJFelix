# Battleground

A very simple battleground game in Rust with [Bevy](https://bevy.org). Plan and roadmap:
[docs/projects/battleground/plan.md](../../docs/projects/battleground/plan.md).

## Develop

The toolchain (Rust with the `wasm32-unknown-unknown` target, and trunk) comes from `mise.toml`:

```sh
mise install
mise run dev    # web build with live reload on http://127.0.0.1:8080
mise run run    # native desktop window
mise run test
mise run lint
mise run build  # release web bundle in dist/
```

On Linux, the native build also needs the udev, Wayland, and xkbcommon development packages.

## Deploy

`cd-deploy-battleground` deploys from `main` to battleground.davidjfelix.com with `mise run deploy`
(`bin/deploy.ts`):

1. The wasm module and everything under `dist/assets/` go to the R2 bucket `battleground-game-files`.
   A static asset on Cloudflare can be at most 25 MiB, and an R2 object has no such limit.
2. `wrangler deploy` uploads `index.html`, the scripts, and the Worker in `worker/index.ts`. The
   Worker serves the R2 files.

While the wasm module downloads, `index.html` shows a loading screen with a progress bar
(`loader.js`, a trunk initializer). To add game assets, put them in an `assets/` folder and copy it
into `dist/` with a `<link data-trunk rel="copy-dir" href="assets" />` in `index.html`.
