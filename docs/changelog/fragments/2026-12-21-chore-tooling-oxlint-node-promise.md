### chore(tooling): oxlint checks Node and Promise code

The root `.oxlintrc.jsonc` turns on oxlint's built-in `node` and `promise` plugins. Their
correctness and suspicious rules run at `error`, like every category that the config turns on. They
reported 11 findings:

- `promise/always-return` (9): each `then()` callback that only causes side effects is now an
  `async` function that awaits the promise. The three store effects in revision.city become `async`,
  as the `@xstate/store` README shows. The other callers start an `async` function with `void`.
- `promise/no-callback-in-promise` (1): the djf.io dev server middleware for Pagefind awaits the
  file read and calls `next()` only when the read fails.
- `promise/valid-params` (1): the finding is zod/mini's `catch(schema, fallback)` in the theme
  package, not `Promise.catch`. It has a disable line, and TypeScript checks its arguments. The
  rule's docs say that TypeScript makes the rule unnecessary (see `linting.md`).
