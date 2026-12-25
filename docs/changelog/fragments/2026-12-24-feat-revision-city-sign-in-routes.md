### feat(revision.city): try three routes for the sign-in token exchange

GitHub sometimes answers the token exchange of a sign-in with a 429. `requestGitHubTokenGrant` in
`github-token-exchange.ts` now has up to three routes: the `LOGIN_EGRESS` binding (our own proxy on
AWS), the `GATEWAY_EGRESS` binding (Cloudflare Gateway) and then a plain `fetch()`. It takes the
next route until GitHub gives a token or refuses the code. No worker has the two bindings yet, so
for now each exchange takes only the plain `fetch()`.

Each try writes one log line with its route, outcome, duration and an exchange id, also when it
succeeds. The log no longer has the start of a 2xx answer that is not JSON, because GitHub can send
a token as form text.
