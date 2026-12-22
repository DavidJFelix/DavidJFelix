### chore(tooling): oxlint runs the Playwright lint rules

The root `.oxlintrc.jsonc` loads `eslint-plugin-playwright` 2.12.3 as an oxlint JS plugin for every
`*.e2e.test.ts` file. So oxlint checks the Playwright tests of the 11 apps that have them, and of
any new app. The 37 rules of the plugin's `recommended` config run at `error`, and so does
`no-hooks`. `max-nested-describe` allows no `describe` block. These two rules apply the testing.md
style to Playwright tests, because the Vitest rules do not see `test.describe` or `test.beforeEach`.
`no-skipped-test` allows a skip on a condition, as its docs describe, and allows no `fixme`.

The rules found 26 problems. The change fixes 14 of them with no disable comment:

- Seven apps read the `og:image` URL with `getAttribute` and then compared it. They now assert it
  with `toHaveAttribute`, which tries again until the page has the value.
- The djf.io search tests use `toBeHidden` in place of `not.toBeVisible`.
- The revision.city keyboard focus test polls the outline in the test body, not in a helper, so
  `expect-expect` sees its assertions.
- The revision.city sign-in test gets the expected start of the sign-in (the dev worker for a per-PR
  preview, GitHub for all other hosts) from a helper. The test has no `if`.

The other 12 are skips on a condition: tests that need a deployed preview or a secret. They stay,
under the `allowConditional` option of `no-skipped-test`.
