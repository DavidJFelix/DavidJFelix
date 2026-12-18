### fix(og): share cards recover from a failed start and refresh after a deploy

The share card renderer in `@davidjfelix/og` kept the promise of its first Takumi start for the life
of the Worker isolate. If that start failed, every later card failed until Cloudflare replaced the
isolate. Now a failed start is dropped, so the next card starts again; cards that arrive during a
start still share it. monicandavid.com's card route no longer keeps its own promise of the runtime
import.

Only revision.city passed the deployed version to the card cache, so the other apps served a card
from the edge cache for up to a day after a deploy. The new `@davidjfelix/og/version` gives
`readDeployedVersion`, which reads the version metadata binding `CF_VERSION_METADATA`.
davidjfelix.com, forzamonica.com, monicandavid.com, pkg.dog, ravrun and startchi.com now declare the
binding and pass the reader, and revision.city uses it in place of its own copy. Without the binding
the reader gives no version, and a card keeps one cache entry per URL as before.
