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

`cd-deploy-battleground` deploys `dist/` from `main` as the assets-only Worker in `wrangler.jsonc`,
on battleground.davidjfelix.com.
