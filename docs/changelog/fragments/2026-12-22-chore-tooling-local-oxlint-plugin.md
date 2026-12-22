### chore(tooling): a local oxlint plugin replaces 14 Biome rules

The new workspace package `@davidjfelix/oxlint-plugin` holds the oxlint rules that this repository
writes itself. The root `.oxlintrc.jsonc` loads it by relative path, so every project that extends
the root config runs it, the OpenCode harness included. It ports 14 Biome rules that oxlint lacks,
or has only in a plugin that the repo cannot turn on: `noThisInStatic`, `noUselessContinue`,
`noUselessStringRaw`, `useSimpleNumberKeys`, `noStringCaseMismatch`, `noVoidTypeReturn`,
`noDynamicNamespaceImportAccess`, `noImplicitAnyLet`, `noSuspiciousSemicolonInJsx`,
`noRedundantUseStrict`, `noExportsInTest`, `useGoogleFontDisplay`, `useVueMultiWordComponentNames`,
and `noSvgWithoutTitle`. All of them run at `error`, and the repository had no findings.
`no-svg-without-title` is stricter than the Biome rule: it also reports a self-closing `<svg />` and
an empty `aria-label`.

These rules are gone from `biome.jsonc`, and so is `noDuplicateAttributes`, because
`react/jsx-no-duplicate-props` covers it in JSX. Biome also ran `noSvgWithoutTitle` and
`noDuplicateAttributes` on `.svg` and `.html` files. Oxlint does not read those files, so no linter
checks them for these two problems now.
