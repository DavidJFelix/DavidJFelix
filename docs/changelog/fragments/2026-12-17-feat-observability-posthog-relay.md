### feat(observability): add the shared PostHog relay

`@davidjfelix/observability` now also holds the first-party PostHog relay that the web apps copy
today behind `/diag`. No app imports it yet. It keeps the behavior of the revision.city copy. The
path picks the PostHog host, and the call goes over HTTPS with the client IP and without the site
cookies. Each answer loses `set-cookie` and gets the sandbox policy.

The relay also removes the `authorization`, `proxy-authorization` and `cf-access-*` request headers,
which the app copies send to PostHog today. It removes the `x-forwarded-*`, `forwarded`, `x-real-ip`
and `true-client-ip` request headers too, so only the client IP from Cloudflare reaches PostHog as
`x-forwarded-for`.

The relay adds a 20 MB limit on the request body. A body with a Content-Length streams through
unchanged. The relay counts the bytes of a body with no Content-Length, and stops the upload at the
limit. It no longer sends the port of a local dev server to PostHog. If PostHog does not start its
answer in 10 seconds, the relay answers 504.
