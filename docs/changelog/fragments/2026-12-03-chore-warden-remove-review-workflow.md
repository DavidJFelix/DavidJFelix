### chore(warden): remove the Warden review workflow

Warden no longer reviews pull requests in this repository. Revision City reviews each push from its
own GitHub App, and Warden has run only on the `Warden` label since 2026-11-02.

This change deletes `.depot/workflows/ci-warden.yml` (the label review job and the branch dispatch
job), `warden.toml`, and `bin/comment-warden-summary.ts` with its test. CONTRIBUTING.md now lists
Revision City as the only reviewer that posts to a PR. The comment style guide and the GitHub
Actions style guide no longer say that Warden runs. The Renovate rule for `@sentry` packages no
longer matches the `getsentry/warden` action. The `@sentry/warden` package and the `.warden/` ignore
entry stay for now.
