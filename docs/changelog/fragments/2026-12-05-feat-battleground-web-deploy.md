### feat(battleground): add a Bevy game with a web deploy

New crate `workspaces/battleground`: a minimal Bevy 0.20 app in which a square moves inside an
arena. trunk builds it to wasm. On battleground.davidjfelix.com, a Cloudflare Worker serves the wasm
module and the game assets from R2, because a static asset can be at most 25 MiB. The page shows a
loading screen with a progress bar while the wasm module downloads. The crate is a member of the
root Cargo workspace, so `ci-rust` lints and tests it. `ci-rust` and the game's workflows now
compile through sccache with Depot Cache as its store, because a cold Bevy build takes many minutes.
`ci-battleground` runs the Worker tests, the web build, and a dry run of the Worker deploy on each
PR. `cd-deploy-battleground` deploys from `main` with the repo's Cloudflare secrets: it creates the
R2 bucket if it is missing, uploads to R2, deploys the Worker, and smokes the page and the wasm URL.
