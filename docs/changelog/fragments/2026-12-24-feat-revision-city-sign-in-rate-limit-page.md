### feat(revision.city): show a page when GitHub limits sign-in

A sign-in that GitHub answered with 429 ended on one line of plain text, and a reload of it said
"Invalid OAuth state". The callback now redirects to `/sign-in-rate-limited`, a page of the app that
says that GitHub is rate limiting Cloudflare and when to try again. It starts a new sign-in or goes
on without one, and both keep the page that the visitor came from. The page answers 503 with
GitHub's `Retry-After`, so Sentry still reports the failed sign-in, now under the address of the
page.

Sentry no longer gets the queries of the sign-in addresses. They held the return path, which can
name a repository, and on the callback the OAuth code.
