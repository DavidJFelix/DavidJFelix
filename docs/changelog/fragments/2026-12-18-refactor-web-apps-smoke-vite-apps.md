### refactor(web-apps): move six apps onto the shared smoke check

alchemy-state-viewer, forzamonica.com, monicandavid.com, onvibes.org, ravrun and startchi.com now
run their local smoke check through `@davidjfelix/smoke`, so each one fetches every client asset of
each route. This closes two gaps. The old check of monicandavid.com found no asset in its relative
`./_app/` paths and passed without one. ravrun answers a missing file with its page and 200, and its
old check took that as a pass. onvibes.org keeps its check of the chat route as an extra check.
