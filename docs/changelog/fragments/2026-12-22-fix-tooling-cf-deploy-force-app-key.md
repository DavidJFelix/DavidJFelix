### fix(tooling): force one cf deploy after the GitHub App key update

Main's deploy of `revision-city-dev` after PR #1436 failed: setting the `GITHUB_APP_PRIVATE_KEY`
secret changed the worker outside a deploy, and `cf deploy` stops on that change. The only reported
difference was the database name of the D1 binding, which the remote config does not keep. The
deploy runs `cf deploy --prebuilt --force` for this one merge. The next PR removes `--force` again.
