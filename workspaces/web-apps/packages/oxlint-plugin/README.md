# @davidjfelix/oxlint-plugin

The oxlint rules of this repository. Each rule covers a case that has no usable built-in oxlint
rule. The first rules come from Biome and keep its rule names in kebab-case.

The root `.oxlintrc.jsonc` loads `src/index.ts` by its relative path, so each project that extends
the root config gets the rules without a dependency on this package. Node.js runs the TypeScript
source directly, so the package has no build step. The harness and the root lint jobs in CI install
only the root tools, so the source must not have a runtime dependency. Import `@oxlint/plugins` only
with `import type`.

## Rules

| Rule                                 | Reports                                                                                         |
| ------------------------------------ | ----------------------------------------------------------------------------------------------- |
| `no-dynamic-namespace-import-access` | `foo[key]` on `import * as foo`                                                                 |
| `no-exports-in-test`                 | An export in a file with top-level `describe`, `it`, or `test` calls                            |
| `no-implicit-any-let`                | `let a` without a type and without a value, in `.ts`, `.tsx`, `.mts`, `.cts`, and `.astro`      |
| `no-redundant-use-strict`            | `'use strict'` in a module, in a class, or in code that is already strict                       |
| `no-string-case-mismatch`            | `a.toLowerCase() === 'Abc'`, which is never true                                                |
| `no-suspicious-semicolon-in-jsx`     | A semicolon after a JSX tag at the end of a line                                                |
| `no-svg-without-title`               | An `<svg>` in JSX without a `title`, an `aria-label`, an `aria-labelledby`, or an `aria-hidden` |
| `no-this-in-static`                  | `this` and `super` in static methods and static blocks                                          |
| `no-useless-continue`                | A `continue` that is the last statement of its loop                                             |
| `no-useless-string-raw`              | `String.raw` on a template without a backslash                                                  |
| `no-void-type-return`                | A returned value in a function with the return type `void`                                      |
| `use-google-font-display`            | A Google Fonts `<link>` in JSX whose `display` hides text while the font loads                  |
| `use-simple-number-keys`             | Object keys such as `0x1`, `1_000`, and `1n`                                                    |
| `use-vue-multi-word-component-names` | A Vue component with a one-word name, from its `name` option or its file name                   |

For a `.vue`, `.svelte`, or `.astro` file, oxlint gives a JS plugin only the script blocks, one at a
time. So no rule sees the template, and `use-vue-multi-word-component-names` does not see a
component without a script block.

## Add a rule

1. Look for a built-in rule first, with `oxlint --rules`.
2. Write `src/rules/<rule>.ts` and `src/rules/<rule>.test.ts`. `testRule` in `src/test-rule.ts` runs
   each case through the `RuleTester` of oxlint.
3. Add the rule to `src/index.ts` and set it to `error` in the root `.oxlintrc.jsonc`. A test fails
   if the root config does not name the rule.
