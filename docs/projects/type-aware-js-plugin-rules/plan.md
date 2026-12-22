# type-aware-js-plugin-rules

**Status**: Blocked on oxlint. Its JS plugins get no TypeScript type information.

Some rules of the TanStack ESLint plugins read the TypeScript type checker. oxlint gives JS plugins
an empty `sourceCode.parserServices`, so these rules cannot run yet
([oxc-project/oxc#19962](https://github.com/oxc-project/oxc/issues/19962), open since 2026-03). When
oxlint gives JS plugins types, turn on each rule below at `error` and fix its findings. Then delete
this project.

## Rules to turn on

| Rule                                                 | Where it goes                                                   | State now                                                                                                                          |
| ---------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `@tanstack/query/no-void-query-fn`                   | `workspaces/web-apps/apps/revision.city/.oxlintrc.jsonc`        | At `error` already. It reports nothing. Delete its comment.                                                                        |
| `@tanstack/router/prefer-structural-sharing`         | `.config/oxlint-tanstack-router.jsonc`                          | Off. Delete the sentence about it in the TanStack Router section of [linting.md](../../contributing/linting.md).                   |
| `@tanstack/start/no-async-client-component`          | new `.config/oxlint-tanstack-start.jsonc`, like the Router file | Plugin `@tanstack/eslint-plugin-start` not installed: its rules throw "requires type information" under oxlint (0.1.0, 2026-12-21) |
| `@tanstack/start/no-client-code-in-server-component` | same                                                            | same                                                                                                                               |

The Start rules check server components. No app imports `@tanstack/react-start/rsc` yet, so expect
no findings. Add the Start plugin to each member that uses `@tanstack/react-start`, the same way as
the Router plugin.

## How to check that types work

1. Read the oxlint release notes and the issue above for type information in JS plugins.
2. In revision.city, write a probe file with
   `useQuery({queryKey: ['a'], queryFn: () => undefined})`.
3. Run `oxlint` on it. If `no-void-query-fn` reports the probe, the types work. Delete the probe.

tsrs, the Rust port of the TypeScript compiler, replaced tsgolint for oxlint's built-in type-aware
rules on 2026-12-22. It does not give JS plugins types (checked 2026-12-21).

## Related

- [linting.md](../../contributing/linting.md) -- the TanStack Router section
- PR #1410 (TanStack Query plugin), PR #1413 (TanStack Router plugin)
