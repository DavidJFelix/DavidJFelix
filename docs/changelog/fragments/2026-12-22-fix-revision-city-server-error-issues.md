### fix(revision.city): give each failing route and status its own Sentry issue

A route that answers 5xx is reported to Sentry from one function, so every report had the same stack
and Sentry put all of them in one issue, titled `reportServerErrorResponse`. A GitHub sign-in 503 on
2026-12-22 joined an issue from an inbox 500 a week before, so it made no new-issue alert. Each
report now has a fingerprint of its method, route, and status, and its title is
`ServerErrorResponse: GET /api/auth/github/callback answered 503`.
