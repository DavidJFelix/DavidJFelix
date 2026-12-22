### fix(tooling): restore the cf deploy guard after the GitHub App key update

PR #1444 added `--force` to `cf deploy` for one deploy, after the `GITHUB_APP_PRIVATE_KEY` update on
`revision-city-dev` made cf stop main's deploy. That deploy is done, so `--force` is removed and cf
again stops a CI upload when a Worker changed outside a deploy.
