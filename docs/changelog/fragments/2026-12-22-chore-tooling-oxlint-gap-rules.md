### chore(tooling): Biome lints only CSS and its own configs

Seven rules in `@davidjfelix/oxlint-plugin` report what the oxlint built-in rules miss of six Biome
rules: `useArrowFunction`, `useLiteralKeys`, `useOptionalChain`, `useExportType`,
`noAssignInExpressions`, and `noOctalEscape`. Those six are gone from `biome.jsonc`, so Biome lints
no JavaScript or TypeScript now. The new rules run at `error`, and the repository had no findings.

Some patterns that Biome reported are not reported now, on purpose. An example is
`a !== null && a.b`, where the optional chain changes the result if `a` is `undefined`.
