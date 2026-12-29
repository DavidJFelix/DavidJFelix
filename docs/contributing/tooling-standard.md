# Tooling Standard

The canonical map of which tool owns which concern, per ecosystem. The rule: **one tool owns each
concern, like-projects share one config.** Per-project overrides only when there's a real,
documented reason.

This document is the reference; the live config lives in `.config/`, `.oxfmtrc.json` /
`.prettierrc.json` / `biome.jsonc` / `.oxlintrc.jsonc` at the repo root, and each project's own
configs under `workspaces/`.

For _where_ those config files live and _what format_ they take, see
[configuration-style.md](configuration-style.md); for which language to write a script in, see
[scripting-style.md](scripting-style.md).

## Ownership map

### Universal (all file types, all projects)

| Concern     | Tool   | Config                 | Enforced by                            |
| ----------- | ------ | ---------------------- | -------------------------------------- |
| Spell check | cspell | `.config/cspell.jsonc` | root `mise run spell` + `ci-spell.yml` |

### JavaScript / TypeScript

Applies to every JS/TS app (Astro, React, Vue, Svelte, TanStack Start, Nuxt, plain Node).

| Concern                                                        | Tool                         | Config                                                                         |
| -------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------ |
| Lint, primary (JS/TS/JSX/TSX + astro/vue/svelte script blocks) | Oxlint                       | root `.oxlintrc.jsonc`                                                         |
| Lint, repo's own rules (the JS rules oxlint lacks)             | Oxlint JS plugin             | `workspaces/web-apps/packages/oxlint-plugin`, loaded by root `.oxlintrc.jsonc` |
| Lint, residual (CSS lint + the Biome configs)                  | Biome                        | root `biome.jsonc`, app `biome.json` extends it                                |
| Format (JS/TS/JSX/TSX, JSON/JSONC, CSS, Vue, Astro, Svelte)    | oxfmt                        | root `.oxfmtrc.json`                                                           |
| Import sorting                                                 | oxfmt (`sortImports`)        | root `.oxfmtrc.json`                                                           |
| Type checking                                                  | tsc (`typescript` 7, native) | app `tsconfig.json` extends `@davidjfelix/tsconfig` or its framework           |
| Markdown / MDX formatting                                      | Prettier (md/mdx only)       | root `.prettierrc.json` (`proseWrap: always`), root `.prettierignore`          |

Oxlint is the primary linter and oxfmt the primary formatter. Biome remains only for CSS linting and
the check of its own configs. A JS rule that oxlint lacks goes in the local plugin
(`workspaces/web-apps/packages/oxlint-plugin`). Rule-level coverage was proven during the migration
by a lint-parity kit (one violating fixture per previously-active Biome rule, asserted against the
engine that took it over); the kit was removed after passing and lives in git history on the
migration PR. Revisit the Biome remainder as oxlint/oxfmt grow (CSS linting). oxfmt formats
`.svelte` through its bundled `prettier-plugin-svelte`, which loads the `svelte` package each Svelte
app declares.

oxfmt sorts imports in this order: protocol imports (`node:`, `bun:`, `cloudflare:`), packages, the
`#`, `@/`, `$`, and `~` aliases, parent paths, then sibling paths. It does not sort the names inside
the braces. A blank line starts a new block, and oxfmt does not move an import across it. An import
with no bindings keeps its position in the block, but oxfmt can move other imports past it. When the
evaluation order matters, put a blank line before and after that import.

oxlint's `import/no-duplicates` reports two imports of the same module, and `oxlint --fix` merges
them. A separate `import type` line is not a duplicate.

Type checking is the native `tsc` (`typescript` 7) wherever the check is bare tsc. Framework apps
keep their framework checker -- `astro check`, `svelte-check`, `vue-tsc` (via `nuxt typecheck`) --
and those embed the TypeScript JS compiler API that the native compiler no longer ships, so every
framework-checked app takes `typescript` 6 from the `typescript-6` catalog, with `@astrojs/check`
declared beside it in the Astro apps. (The Astro apps ran `typescript` 7 for a while by keeping
`@astrojs/check` and a `typescript` 6 at the web-apps workspace root for `astro check` to walk up
to; astro 7.3.4 closed that seam by resolving `typescript` from the app itself and refusing 7 --
rationale note in the root `bunfig.toml`.) Renovate holds the `typescript-6` catalog below 7 until
the checkers support TS 7, expected around 7.1.

An app that has no framework-owned `tsconfig.json` extends `@davidjfelix/tsconfig/base.json` from
`workspaces/web-apps/packages/tsconfig`, and so do the shared packages. The base holds the compiler
options. The app keeps only what is its own: `include`, `exclude`, `paths`, and `types`. The Astro,
SvelteKit, and Nuxt apps extend the config that their framework generates.

### Rust

| Concern   | Tool                      | Config                                                      |
| --------- | ------------------------- | ----------------------------------------------------------- |
| Toolchain | rustup (mise installs it) | root `rust-toolchain.toml` (one pinned stable release)      |
| Lint      | clippy                    | lint levels in root `Cargo.toml`, behavior in `clippy.toml` |
| Bevy lint | bevy_lint                 | `[workspace.metadata.bevy_lint]` in root `Cargo.toml`       |
| Format    | rustfmt                   | none: stock defaults                                        |

Every Rust crate (Exercism, Advent of Code) is a member of the one root Cargo workspace, with one
`Cargo.lock`. A crate opts in to the lint tables with `[lints] workspace = true`;
`mise run check:rust-lints` fails when a crate does not, or when a source file overrides a lint
inline. The mise tasks are `lint:rust`, `lint:bevy`, `check:rust-lints`, `format:rust`, and
`test:rust`, and the `CI rust` workflow runs them. Renovate updates the toolchain pin, and the
bevy_lint pin in `bin/lint-bevy.ts` (with the nightly toolchain that comes with it).

### Go _(aspirational — no Go in the repo today)_

| Concern | Tool              |
| ------- | ----------------- |
| Lint    | golangci-lint     |
| Format  | gofmt / goimports |

## Ecosystem defaults

The ownership map above covers quality tooling; this covers the rest of what agents reach for.

- **Runtime**: Node 26 and bun, both managed via mise. `.config/mise.toml` declares the runtimes and
  the non-npm CLIs (actionlint, ghalint, zizmor, pinact, depot, worktrunk) with version ranges;
  `.config/mise.lock` pins exact versions. Whenever you add a tool or bump a version, run
  `mise install` and commit the resulting `mise.lock` change in the same PR -- CI fails on a stale
  lockfile. (If `mise install` hits the GitHub releases API rate limit, set `GITHUB_TOKEN` -- a
  no-scope PAT works -- and retry. Do not skip the lockfile update.) The mise pin is the only Node
  version: no `package.json` declares `engines.node`, and `mise run check:runtime-pins` fails on
  one. The field does nothing here: bun does not enforce it, no package is published, and the
  Workers do not run on Node.
- **npm-distributed tools**: the repo-root `package.json` pins every npm CLI the repo runs as a tool
  -- `@biomejs/biome`, `oxlint`, `oxfmt`, `prettier`, `cspell` and its JUnit reporter, the pi coding
  agent, `turbo` -- as exact-version devDependencies of the root workspace package, locked by the
  root `bun.lock`. The root `bunfig.toml` uses bun's isolated linker, so nothing but the tools
  themselves is visible at the top of the root `node_modules` -- a member resolving a bare specifier
  walks up to it, and a transitive dependency of a root tool must never be what it finds. Two things
  put those bins on PATH: mise's `[env] _.path` directive adds the root `node_modules/.bin` to every
  activated shell and every `mise run` / `mise exec`, and `bun run` walks up from any directory to
  the repo root on its own, so a member's `lint` / `format` scripts find the same copies without
  activation, and `bin/plan-affected-apps.ts` reaches turbo with `bun run turbo`. CI jobs that run
  only the tools install them with `bun install --frozen-lockfile --filter ./`, which skips the
  dependencies of every member. Bump a tool by editing the root manifest, running `bun install`
  there, and committing the lockfile with it.
- **Catalogs**: each dependency that two or more members declare is pinned once, at an exact
  version, in the root `package.json`'s `workspaces.catalog`, and every member references it as
  `catalog:`, peer dependencies included, so that members stay on one version. A dependency that
  only one member declares stays in that member's manifest. When a second member adds it, move it to
  the catalog. `typescript` has two named catalogs in `workspaces.catalogs`: the framework-checked
  apps reference `catalog:typescript-6`, and every other member references `catalog:typescript-7`.
  The Renovate bun manager now reads both kinds of catalog. The JSONata custom manager in
  `.github/renovate.json` reads them too, and its post-upgrade `bun install --lockfile-only`
  refreshes `bun.lock` after each catalog update. Delete the custom manager and its post-upgrade
  task when a bun manager catalog update shows that it refreshes `bun.lock`.
- **JS/TS package manager**: `bun` -- installer (`bun install`), script runner (`bun run`), and
  local-bin runner (`bun x`). Node stays the toolchain runtime: vitest, Playwright, cf, wrangler,
  and the framework CLIs all run on the mise-pinned node, and `bun test` does not replace vitest.
  Code that runs on bun itself is the exception: the scripts in `bin/` and the services in
  `workspaces/services/` test with `bun test`, so that the tests use the runtime of the code. `npm`
  projects should be converted unless there's a good reason; `yarn` and `pnpm` are retired. The repo
  root is one bun workspace: the web apps, their shared packages, the services, and the exercise
  packages under `workspaces/joy-of-react/` and `workspaces/advent-of-code/2020/` are its members,
  so a single `bun install` at the root covers every project and shared code resolves through
  workspace links -- no per-project install ordering, and no `file:` dependency to install first.
  The root owns the settings that used to be copied per project: one `bunfig.toml` with
  `minimumReleaseAge = 86400` (bun's release-age cooldown is off by default and the file is not
  inherited from parent directories), and one `trustedDependencies` allowlist for native build
  scripts -- note that declaring the field replaces bun's default trust list, so it must name
  everything any project relies on (esbuild, workerd, sharp, and friends), not just additions.
  Dependency `overrides` also apply workspace-wide and live in the root package.json. That is why
  the OpenCode harness (`workspaces/harnesses/opencode`) keeps its own install root: the root
  overrides pin `effect` to 4.2.0 for every member, `@opencode/sdk` depends on `effect` 4.1.0
  exactly, and a bun override cannot be scoped to one member.
- **Patched packages**: if an update breaks a transitive dependency that has no maintainer, patch
  that dependency with `bun patch`. Do not hold the update back. Patches live in the root `patches/`
  directory, each under a kebab-case name. The root package.json `patchedDependencies` field maps
  each patch to one exact package version. When the package releases its own fix, delete the patch.
  The one patch today is `mischnic-json-sourcemap.patch`. Parcel's JSON parser asks `@lezer/lr` for
  a `json` dialect that its grammar does not define, and `@lezer/lr` 1.4.14 throws on an unknown
  dialect. The patch removes that request.
- **Lockfiles**: one per package-manager root. That is one `bun.lock` at the repo root for the whole
  workspace, plus one for each harness under `workspaces/harnesses/`. If a root has both
  `pnpm-lock.yaml` and `bun.lock`, keep `bun.lock` and delete `pnpm-lock.yaml`.
- **Python**: `uv`. `pip` is banned -- never invoke it directly. `poetry` is banned.
- **Rust**: `cargo`. **Go**: `go mod`.
- **Tasks & scripts**: prefer `mise` tasks; Turborepo (a repo-root devDependency) fans them out
  across the root workspace and owns the caching. If a task is too complex for a mise task, write it
  as a `bun` script in a `bin/` directory -- the full language-choice order and the `sed`/`perl` ban
  (which includes CI) live in [scripting-style.md](scripting-style.md). Remove `justfile`s when
  found. Do not introduce new task tooling (moon, Taskfile, etc.) without an explicit ask.
- **Deployment**: Cloudflare. (Vercel has been dropped -- remove references when encountered.)
  Pulumi / SST / Alchemy may come in later; not needed yet.
- **Workers compatibility date**: every Worker uses one compatibility date, `COMPATIBILITY_DATE` in
  `bin/check-runtime-pins.ts`. `mise run check:runtime-pins` (in `ci-repo.yml`) fails when a Worker
  config (`cloudflare.config.ts`, or a wrangler config for the Workers that still deploy with
  wrangler), or a file in the script's `MIRRORS` list, states another date. A `cloudflare.config.ts`
  states the date once, also when its modes build more than one worker. A Worker that cannot use the
  date yet goes in the script's `EXCEPTIONS`, with the reason. Move the date on purpose, in a PR of
  its own, because it changes runtime behavior. Renovate's cloudflare group PR reminds you, but does
  not move it. The steps:
  1. Pick a date that is not later than the oldest workerd that a Worker uses. Look in the root
     `bun.lock` (wrangler, `cf`, and `@cloudflare/vite-plugin`), the harness `bun.lock`, and the
     `wrangler@` pin in `workspaces/battleground/bin/upload-game-files.ts`. A workerd version
     `1.YYYYMMDD.x` supports dates up to `YYYY-MM-DD`. Read the
     [compatibility flags](https://developers.cloudflare.com/workers/configuration/compatibility-flags/)
     that become default between the old and the new date.
  2. Set `COMPATIBILITY_DATE`, then run `mise run check:runtime-pins:fix`. It writes the date into
     every config. The worker types follow on their own: each build and `cf workers types` generate
     them from the config into the gitignored `.cloudflare/types/`.
  3. In the PR, list each Worker whose date moves. The preview deploys and smoke tests prove them.
     If a Worker fails, move it into `EXCEPTIONS`.

## How enforcement is wired

- **Spell check** is a single repo-wide gate. cspell is a root tool (a devDependency of the
  repo-root `package.json`), run via `mise run spell` over the repo's own sources (`workspaces/`,
  `Exercism/`, `dotfiles/`, `docs/`, `bin/`, root markdown, `.config/`, `.github/`). Noise is
  filtered by `ignorePaths` in `.config/cspell.jsonc` (node_modules, build output, generated trees,
  lockfiles). The `ci-spell.yml` workflow runs it on every push and PR — no paths filter, because
  it's universal. CI runs `mise run spell:ci`, the same check with the JUnit reporter swapped in on
  the command line, and uploads the report so Depot's test results view lists each misspelling. Apps
  do **not** carry their own cspell dependency or `spell` script; the root gate covers them.
- **Oxlint + Biome + oxfmt + typecheck + tests** are per-project scripts in each project's
  package.json, mirrored as mise tasks in its `mise.toml` for working inside one app. Turborepo
  orchestrates them across the workspace from the root `turbo.jsonc`: `mise run check` at the repo
  root runs the whole graph, and one `ci-web-apps.yml` workflow does the same in CI.
  `mise run check:all` runs that graph, each harness check (`ci-harnesses.yml`), and the root-level
  checks in one command. What actually executes is decided by the dependency graph and the cache,
  not by path filters -- a change to a shared package re-runs its consumers because they depend on
  it.
- **Repo-root files** that no workspace member owns are gated by `ci-repo.yml`. The root
  `mise run format` task runs oxfmt over two globs: every file at the root (`package.json`,
  `turbo.jsonc`, `tsconfig.json`, the lint and format configs), and the root-owned directories
  (`bin/`, the session hook in `.claude/hooks/`, `.config/`, `.github/`, `.vscode/`, and the
  battleground scripts). Biome lints its own configs. The TypeScript in `bin/`, the session hook,
  and `workspaces/battleground` gets the same checks as a web app: `mise run typecheck:scripts`
  (tsc, with the root `tsconfig.json` and the battleground's own) and `mise run lint:scripts`
  (type-aware oxlint).
- **Repo-owned Markdown** (`docs/`, root `*.md`, `.github/`, the exercise trees, `dotfiles/`) is
  format-gated by the root `mise run format:md` task (a bare `prettier --check .`, scope set by
  `.prettierignore`) and `ci-docs.yml`. Apps are excluded — their per-app format gates own their
  markdown, and djf.io's blog content keeps its semantic line breaks via the app's own
  `.prettierignore`. The hash-locked `.agents/` skills are excluded too.

## Known caveats / open decisions

- **Two trees stay outside every check on purpose.** `workspaces/daily-ui/` (no manifest) and the
  Zig day of Advent of Code 2023 are non-compiling one-offs: no workspace, lint, format, spell, or
  Markdown check reads them. The exercise trees and `dotfiles/` are in scope. The spell check reads
  `workspaces/`, `Exercism/`, and `dotfiles/`; `.config/cspell.jsonc` leaves out the puzzle inputs,
  the docs that the Exercism CLI writes, and an iTerm2 preferences export by path. The root Markdown
  check covers the same trees, with three exceptions: the web apps and shared packages, which own
  their Markdown; the Exercism CLI docs; and the Joy of React course licenses. The JavaScript and
  TypeScript exercises under `workspaces/joy-of-react/` and `workspaces/advent-of-code/2020/` are
  members of the root bun workspace, and `ci-web-apps.yml` runs their lint, format, typecheck, and
  build scripts with the web apps. Every Rust crate is a member of the root Cargo workspace, which
  the `CI rust` workflow lints, formats, and tests (see [Rust](#rust)).
