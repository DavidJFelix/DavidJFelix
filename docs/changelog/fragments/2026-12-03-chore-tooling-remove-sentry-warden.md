### chore(tooling): remove the @sentry/warden package

The repo-root `package.json` no longer pins `@sentry/warden`, and the root `bun.lock` drops it and
the packages only it needed. Nothing ran the CLI after the Warden review workflow and `warden.toml`
were deleted. The `.warden/` entry leaves `.gitignore`. The tool lists in `.config/mise.toml`, the
`setup-mise` action, the session start hook, `tooling-standard.md`, and the `dependency-freshness`
skill no longer name warden. The `setup-mise` action and the session start hook list pi in its
place. The Renovate rule for `@sentry` packages no longer mentions warden. The pi coding agent pin
stays.
