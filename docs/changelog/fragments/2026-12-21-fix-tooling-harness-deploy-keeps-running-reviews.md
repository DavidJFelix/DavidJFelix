### fix(tooling): let a running review finish on the old harness code after a deploy

The harness deploy passes `--durable-objects-code-update-mode deferred` and
`--durable-objects-code-update-max-delay 4500` to `cf deploy`. A running `ReviewAgent` object keeps
the harness code that its review started with until the object goes idle, about 30 s after the last
ask of the review. A new review starts on the new code at once. Before, Cloudflare's default delay
of 300 s reset every object that was still busy, and its asks failed. 4500 s is more than twice the
longest review (2130 s) in the 14 days to 2026-12-21. Cloudflare still resets an object that is busy
after the delay, and deferral is best effort: a runtime update can reset an object earlier.
