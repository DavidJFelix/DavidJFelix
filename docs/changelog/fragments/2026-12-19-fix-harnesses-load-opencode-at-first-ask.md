### fix(harnesses): load OpenCode at the first ask, not at Worker start

The OpenCode harness now builds with vite and the Cloudflare vite plugin from a
`cloudflare.config.ts`, and deploys with `cf deploy --prebuilt`, as the web apps do. The build puts
OpenCode in modules of its own, which compile at the first ask. Before, wrangler put the whole
Worker in one 20 MB module. Since #1248 moved the compatibility date to 2026-12-01, Cloudflare
counts the compile of that module in the Worker start. It limits the start to 1 second. The median
start was 390 ms, and 3 of 37 deploys failed with error 10021. The modules that load at Worker start
are now 206 KiB, and the local start profile of `cf workers check` fell from 310 ms to 15 ms. The
smoke test runs on the vite build in workerd, and it fails when the start modules are larger than 1
MiB. The Durable Object class is now in `exports`, not in `migrations`, and Cloudflare allows no
move back. The harness no longer depends on wrangler.
