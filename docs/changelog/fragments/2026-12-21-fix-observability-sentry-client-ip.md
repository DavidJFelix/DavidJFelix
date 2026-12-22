### fix(observability): send the visitor's IP through the Sentry relay

The shared Sentry relay forwarded envelopes with no client IP, so Sentry gave every browser error in
every app the IP of the Cloudflare Worker (`2a06:98c0:3600::103`). All visitors counted as one user,
with the location of the Worker. The relay now sends the IP from `cf-connecting-ip` as
`x-forwarded-for`, as the PostHog relay does. It sends no other header of the request.
