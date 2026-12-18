### feat(observability): move revision.city to the shared relays

The new package `@davidjfelix/observability-tanstack-start` turns the shared Sentry and PostHog
relays into the `server` option of a TanStack Start file route. revision.city's `/bugs` and
`/diag/*` routes now use it, and the app's own copies of the two relays are gone.

For revision.city, the Sentry relay now forwards the same bytes it gets, up to 1 MiB and 64 KiB, and
answers 413 above that. A build with no Sentry DSN, such as a preview, forwards nothing and
answers 404. The PostHog relay no longer sends the visitor's `authorization`, `proxy-authorization`
and `cf-access-*` headers to PostHog. It replaces the visitor's forwarding headers with the client
IP from Cloudflare, and it limits the request body to 20 MB. Both relays answer 504 if the upstream
does not start its answer in 10 seconds.
