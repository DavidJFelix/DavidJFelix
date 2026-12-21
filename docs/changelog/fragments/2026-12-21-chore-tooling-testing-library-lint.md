### chore(tooling): Testing Library lint rules

`eslint-plugin-testing-library` and `eslint-plugin-jest-dom` run as oxlint JS plugins in the members
that use Testing Library: revision.city, f311x, and `packages/flags`. Each member's
`.oxlintrc.jsonc` turns on the 22 Testing Library rules for React at `error` in its DOM tests.
revision.city is the one member with jest-dom matchers, so it also turns on all 13 jest-dom rules.
All 160 findings are fixed, with no disables:

- Testing Library tests query through `screen` and by role, not through `container` or
  `querySelector`. Hook tests destructure what `renderHook` returns.
- Tests wait for the state they need with `findBy*` or `waitFor`, not with `act` around an event
  that Testing Library already wraps in `act`.
- Assertions use the jest-dom matcher for what they check, such as `toHaveTextContent`,
  `toHaveAttribute`, `toBePressed`, and `toHaveStyle`.
- Vitest runs with `globals: true`, so Testing Library cleans up after each test by itself, and the
  manual `cleanup` calls are gone.

The `testing-library/utils-module` setting is `off`, as the plugin's documentation shows for false
positives: no module re-exports Testing Library, so only its own imports count as its utilities.
