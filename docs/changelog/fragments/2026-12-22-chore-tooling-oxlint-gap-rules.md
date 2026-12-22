### chore(tooling): Biome lints only CSS and its own configs

Seven rules in `@davidjfelix/oxlint-plugin` report what the oxlint built-in rules miss of six Biome
rules: `useArrowFunction`, `useLiteralKeys`, `useOptionalChain`, `useExportType`,
`noAssignInExpressions`, and `noOctalEscape`. Those six are gone from `biome.jsonc`, so Biome lints
no JavaScript or TypeScript now. The new rules run at `error`, with no findings in the repository.

Nine projects also turned on JavaScript rules in their own Biome configs. Oxlint has those rules
now: `react/rules-of-hooks` and `react/jsx-fragments` run everywhere, and seven more run in
calendar-visualizer. Two new plugin rules cover the rest: `no-unused-template-literal` and
`no-useless-else`. They found nine plain template literals, which are string literals now.

Some patterns that Biome reported are not reported now, on purpose. An example is
`a !== null && a.b`, where the optional chain changes the result if `a` is `undefined`.
