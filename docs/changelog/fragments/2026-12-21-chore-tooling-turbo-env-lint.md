### chore(tooling): lint environment variables against turbo.json

oxlint loads `eslint-plugin-turbo` 2.11.17 as a JS plugin from the root config. Its rule
`no-undeclared-env-vars` runs at `error` in every member of the root workspace. The rule reports an
environment variable that the code reads and that `turbo.json` does not list. The rule reads
`turbo.json`, so `turbo.json` is now an input of the `lint` task.

The rule found a bug. Strict env mode removed `PREVIEW_URL`, `PLAYWRIGHT_PORT`, and the Cloudflare
Access and session secrets from `turbo run test:e2e`. That command then tested a local build, even
when `PREVIEW_URL` was set. The `test:e2e` task now lists each variable that the Playwright configs
and suites read, with the secrets in `passThroughEnv`. The `build` and `test` tasks list `NODE_ENV`,
because Vite, Parcel, and Vitest keep its value when it is set.

The other findings are names whose values have no effect on a build output. The rule's documentation
allows such names in its `allowList`, and the root config lists them:

- Vite's built-in names (such as `MODE`, `DEV`, and `SSR`) and `VITEST`, which Vite and Vitest set
  themselves.
- The secrets that only the revision.city worker reads.
- The variables that only scripts outside turbo read from `process.env`: mise tasks, workflow steps,
  and the revision.city `review` script.

The repo-root scripts, the session hook, the battleground scripts, and the OpenCode harness are
outside turbo. Their configs extend `.config/oxlint-outside-turbo.jsonc`, which turns the rule off.
