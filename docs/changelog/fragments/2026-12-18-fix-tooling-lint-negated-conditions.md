### fix(tooling): lint negated conditions again

`.oxlintrc.jsonc` turned `unicorn/no-negated-condition` off because its comment said the eslint core
twin `no-negated-condition` was on through the pedantic category. But that category is off and the
core rule was not listed, so no linter checked negated conditions. The config now turns
`no-negated-condition` on as an error, and the unicorn twin stays off. The seven places it found are
fixed by swapping the branches. They are in six files: three in revision.city's review code, two in
f311x, and `bin/changelog-rollup.ts`.

The config drops `vitest/no-duplicate-hooks`: `vitest/no-hooks` already reports every hook,
duplicates included. The Biome comments on `useOptionalChain` and `useExportType` now give the true
reason they stay in Biome. Their oxlint twins work now that oxlint is type-aware, but a fixture
showed different findings. `typescript/prefer-optional-chain` is a nursery rule, and
`typescript/consistent-type-exports` does not report `export {type A}`.
`docs/contributing/linting.md` no longer says that the pedantic category turns the core rule on. The
comment on `react/react-in-jsx-scope` now names the suspicious category, which turns that rule on.
