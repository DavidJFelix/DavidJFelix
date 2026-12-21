### chore(tooling): oxlint warnings become errors

Every oxlint rule that was at `warn` in the root `.oxlintrc.jsonc` is now at `error`, except the
four in the marked list below, and so are the `suspicious` and `perf` categories. The findings of 25
rules are fixed across the web apps, the Advent of Code 2020 days, and the Joy of React projects.
One of these fixes closes a real bug: the forzamonica cart flushed the gift note from a stale
closure at checkout.

Four rules stay at `warn` in one marked list until a follow-up PR fixes each:
`typescript/no-unsafe-type-assertion` (90), `eslint/no-await-in-loop` (64),
`react-perf/jsx-no-new-function-as-prop` (104), and `react-perf/jsx-no-new-object-as-prop` (36).
`tailwindcss/no-arbitrary-value` (29) stays at `warn` in the f311x and ravrun configs on the same
terms. `oxc/no-map-spread` is off, because its fix is to mutate in place, and `no-underscore-dangle`
allows TanStack Router's `_splat` parameter.
