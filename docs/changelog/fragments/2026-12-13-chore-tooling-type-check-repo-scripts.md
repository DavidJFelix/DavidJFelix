### chore(tooling): type-check, lint, and format the repo scripts like the web apps

The TypeScript that runs CI and the deploys now gets the same checks as a web app. A root
`tsconfig.json` covers `bin/` and the session hook in `.claude/hooks/`, and
`workspaces/battleground/tsconfig.json` covers the battleground scripts, the Worker, and
`loader.js`. The new `mise run typecheck:scripts` task runs tsc over both. `mise run lint:bin`
became `mise run lint:scripts`, which runs type-aware oxlint over the same files. The root package
now installs `typescript`, `@types/bun`, and `oxlint-tsgolint`, so `bin/.oxlintrc.jsonc`, which
turned type-aware linting off, is gone. The battleground stays outside the bun workspace: the root
tasks reach its 9 script files without a `package.json`, a lockfile entry, or a turbo package.

The root `mise run format` task now runs oxfmt over two globs instead of a list of 12 config files:
every file at the root, and the root-owned directories (`bin/`, `.claude/hooks/`, `.config/`,
`.github/`, `.vscode/`, and the battleground). `ci-repo` runs the new type check as its own job and
now also triggers on the session hook, the battleground, and every root file.

The checks found 18 type errors, 15 lint errors, and 5 unformatted files. All are fixed in the code.
The test fakes in `bin/` now match the narrower fetch type that `resolveSubdomain` takes, and the
tests no longer `await` bun's `rejects` matchers, which wait for the promise and return nothing.

The dependency-freshness skill no longer tells agents to run pnpm. It also lists the Cargo crates as
members of the one root workspace.
