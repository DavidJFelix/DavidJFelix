### fix(revision.city): reload once when a lazy chunk fails during version skew

A deploy takes some seconds to reach every Cloudflare location, so a new page can get a 404 for a
new chunk (Sentry REVISION-CITY-A). The page now also reloads once when the failed chunk answers
200, not only 404.
