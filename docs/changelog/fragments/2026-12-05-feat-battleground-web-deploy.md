### feat(battleground): add a Bevy game with a web deploy

New crate `workspaces/battleground`: a minimal Bevy 0.20 app in which a square moves inside an
arena. trunk builds it to wasm. On battleground.davidjfelix.com, a Cloudflare Worker serves the wasm
module and the game assets from R2. The wasm module is 19.5 MB now, and a static asset can be at
most 25 MiB, so R2 lets the game grow past that limit. The page shows a loading screen with a
progress bar while the wasm module downloads. The crate is a member of the root Cargo workspace, so
`ci-rust` lints and tests it. A cold Bevy build takes many minutes, so `ci-rust` and the game's
workflows cache `target/` and also compile through sccache with Depot Cache as its store: a change
to `Cargo.lock` then compiles again only the crates that no earlier run compiled. `ci-battleground`
runs the Worker tests, the web build, and a dry run of the Worker deploy on each PR.
`cd-deploy-battleground` deploys from `main` with the repo's Cloudflare secrets: it creates the R2
bucket if it is missing, uploads to R2, deploys the Worker, and smokes the page and the wasm URL.
