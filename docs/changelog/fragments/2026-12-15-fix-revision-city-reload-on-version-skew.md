### fix(revision.city): reload once when a lazy chunk fails during version skew

A deploy takes some seconds to get to all Cloudflare locations. In that time, a page from the new
deploy can ask for a new chunk at a location that still runs the old deploy, and get a 404. On
2026-12-15 this broke the home page on the dev site 9 seconds after a deploy (Sentry
REVISION-CITY-A). The page reloads once for a missing chunk, but it reloaded only when the chunk in
the error answered 404 to a second request. Here that chunk answered 200: the browser names the
first chunk of the import, and the missing file was a chunk that it imports. The page now also
reloads when the chunk answers 200, because a reload then repairs the page. A network error or a
server error still does not reload, and each chunk still gets at most one reload in a session.
