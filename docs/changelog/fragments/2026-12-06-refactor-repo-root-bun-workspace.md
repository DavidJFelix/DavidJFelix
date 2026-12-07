### refactor(repo): make the repo root the one bun workspace

The repo root is now the bun workspace root, which reverses the old "no repo-root workspace" rule.
The root tools, the 12 web apps and 2 shared packages, and the 10 exercise packages that sat outside
every workspace (the two joy-of-react projects and the 8 Advent of Code 2020 TypeScript days) share
one `package.json`, one catalog, and one `bun.lock`. `turbo.json`, `biome.jsonc`, `.oxlintrc.jsonc`
and `bunfig.toml` moved up from `workspaces/web-apps/`, and every nested Biome config now extends
the root with `"extends": "//"`. The merged lockfile keeps every version that the two old lockfiles
had resolved, with three exceptions. The web apps' Prettier 3.10.2 copy became the root's 3.10.1
pin. Two transitive packages of the root tools moved inside their ranges: safe-buffer from 5.2.1 to
5.1.2, and brace-expansion from 5.0.12 to 5.1.2.

Turbo now sees the root, so the root config that shapes a task result is in `turbo.json`'s
`globalDependencies`, and `bin/turbo-run.ts` and its `REPO_CONFIG_HASH` variable are gone. Biome
lints its own root config from the root `format` task. CI jobs that run only the root tools install
them with `bun install --filter ./`. The other jobs, the session hook, and Renovate's catalog
manager install at the root.

`ci-web-apps.yml` now checks the exercise packages with the web apps. The exercises dropped pnpm and
their per-package tool pins, and take their shared versions from the catalog. Joining the gate found
real drift: TypeScript 7 refused to build all 8 Advent of Code days until each tsconfig set
`rootDir`. The lint and format fixes in the exercises change no program output.

The OpenCode harness keeps its own install root, because the root overrides pin `effect` to 4.2.0
for every member and `@opencode/sdk` depends on `effect` 4.1.0 exactly. `workspaces/daily-ui` and
the Zig day of Advent of Code 2023 stay outside every workspace on purpose, as non-compiling
one-offs.
