### fix(ravrun): let a browser navigation to a worker route reach the worker

With the single-page-application not-found handling, Cloudflare answers a browser navigation
(`Sec-Fetch-Mode: navigate`) to a path with no asset with the SPA shell, and the worker does not
run. So a browser tab that opened the OG card at `/og/default.png` showed the shell, not the image.
A navigation to the PostHog proxy (`/diag/*`) or the Sentry tunnel (`/bugs`) also got the shell. The
SDK requests to the two relays were not affected, because they are fetches, not navigation requests.

`runWorkerFirst` in `cloudflare.config.ts` now lists the three routes. A list also stops the
navigation check for all other paths. So a plain fetch of an unknown path now gets the shell with
status 200, not a 404 from the worker. A new e2e test requests each route as a navigation, and CD
Preview runs it against the per-PR preview.
