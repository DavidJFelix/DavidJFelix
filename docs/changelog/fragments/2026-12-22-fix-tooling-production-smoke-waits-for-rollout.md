### fix(tooling): let the production smoke check wait for the new version

The `deploy revision-city` job on main failed in 6 of 32 deploys since 2026-12-21. Each deploy
itself passed. The `smoke production` step then found a JS file that answered 404.

After a deploy, Cloudflare serves the old and the new version together for a time. A page of one
version can then name a file that the other version does not have. Since PR #1371 the check fetches
every JS and CSS file that a page names. For the three routes of revision.city that is about 35
requests, and one request that reaches the other version fails the attempt. The five attempts ended
after about 25 seconds, when both versions were still live.

The step now sets 24 attempts, 5 seconds apart, so it waits up to about two minutes. A site that
serves the new version at once still passes on the first attempt. `bin/smoke-url.ts` also prints the
problem of each failed attempt before it tries again, so the log shows what the check waited for.
