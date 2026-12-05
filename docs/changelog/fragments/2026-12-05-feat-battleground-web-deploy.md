### feat(battleground): add a Bevy game with a web deploy

New Rust crate `workspaces/battleground`: a minimal Bevy 0.20 app in which a square moves inside an
arena. trunk builds it to wasm, and an assets-only Cloudflare Worker serves the bundle on
battleground.davidjfelix.com. `ci-battleground` runs rustfmt, clippy, the unit tests, and the web
build on each PR. `cd-deploy-battleground` deploys from `main` with the repo's Cloudflare secrets
and smokes the live page.
