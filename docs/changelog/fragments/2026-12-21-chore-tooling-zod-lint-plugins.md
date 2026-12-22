### chore(tooling): lint zod schemas with eslint-plugin-zod

oxlint loads `eslint-plugin-zod` and `eslint-plugin-zod-mini` as JS plugins from the root config, so
every member and the bin scripts get them. The strict rule set of each plugin runs at `error`. The
djf.io config makes `astro/zod` count as a zod import, because `extends` does not carry `settings`.
`no-dynamic-schema-value` stays off: its docs say it helps only with zod-compiler, which no app
uses. The fixes:

- Every import from `zod` is a namespace import, and every schema variable name ends in `Schema`.
- Schemas built in a function body move to module scope. `listAllPages` in revision.city takes the
  schema of a page.
- `z.unknown()` becomes `z.json()` for parsed JSON, or a specific schema where the shape is known.
- The revision.city stores replace each bare `z.custom()` with a schema of the real shape. A
  `satisfies` check or the constant behind the type keeps each schema equal to its type.
- Each refinement and custom schema has an error message.

The change adds two disable comments, where the rule's docs allow one. `no-function-scoped-schema`
matters only with zod/compile, and Astro gives `image()` only to a schema function.
`no-promise-schema` allows `z.promise()` on purpose, and `z.function` can type an async callback
only through it.
