# @davidjfelix/observability

The first-party relays for Sentry and PostHog. A content blocker drops requests to
`*.ingest.sentry.io` and `*.posthog.com`. So each app sends its telemetry to its own origin, and a
route on its Worker forwards it. This package holds the relays and every check. It imports no
framework, so that one adapter package for each framework can turn a relay into a route file.

The apps import the TypeScript source, so the package has no build step. Each subpath is its own
module, and the package has no side effects. The `.` subpath holds only the route constants, so
client code that imports it gets no relay code.

| Subpath     | Contents                                                                                    |
| ----------- | ------------------------------------------------------------------------------------------- |
| `.`         | `SENTRY_TUNNEL_ROUTE` (`/bugs`) and `POSTHOG_PROXY_PREFIX` (`/diag`), for the client SDKs   |
| `./sentry`  | `relayToSentry` and `SENTRY_ENVELOPE_BYTE_LIMIT`, for the route at `SENTRY_TUNNEL_ROUTE`    |
| `./posthog` | `relayToPostHog` and `POSTHOG_BODY_BYTE_LIMIT`, for the routes under `POSTHOG_PROXY_PREFIX` |
| `./browser` | `startSentry` and `startPostHog`, for the browser start-up in each framework adapter        |

## Sentry relay

`relayToSentry(request, {dsn})` forwards an envelope only to the Sentry project of `dsn`, the app's
own public DSN. The envelope must name the same project in its first line. With no `dsn`, the relay
forwards nothing and answers 404, so a preview or a local build with no DSN has no relay. The relay
sends the client IP from `cf-connecting-ip` as `x-forwarded-for`, so that Sentry records the
visitor's IP and location and not those of the Worker. It sends no other header of the request.

The relay forwards at most `SENTRY_ENVELOPE_BYTE_LIMIT` bytes: one event or transaction at Sentry's
[1 MiB item limit](https://develop.sentry.dev/sdk/foundations/envelopes/#size-limits), plus its
header lines. Today the apps send errors and traces only. Raise the limit before an app turns on
attachments, Session Replay or profiling.

## PostHog relay

`relayToPostHog(request)` forwards each request under `POSTHOG_PROXY_PREFIX` to PostHog US Cloud.
The SDK bundle and remote config go to the assets host, and the other paths go to the ingestion
host. The relay removes the site cookies and the `authorization`, `proxy-authorization` and
`cf-access-*` headers. It sends the client IP from `cf-connecting-ip` as `x-forwarded-for`, and
removes the `x-forwarded-*`, `forwarded`, `x-real-ip` and `true-client-ip` headers of the request.
It removes `set-cookie` from each answer, and adds `content-security-policy: sandbox` to each
answer.

The body streams through. A body over `POSTHOG_BODY_BYTE_LIMIT`, the
[20 MB request limit](https://posthog.com/docs/api/capture) of PostHog, gets 413. A body with a
Content-Length goes through unchanged, so PostHog gets the same length. The relay counts the bytes
of a body with no Content-Length, and stops the upload at the limit.

## Browser start-up

`startSentry` and `startPostHog` start each tool once per page, with the options that every app
gives: the Sentry tunnel at `SENTRY_TUNNEL_ROUTE`, and PostHog through `POSTHOG_PROXY_PREFIX` with
no cookies and no storage. A blank DSN or key starts nothing. An SDK that does not load, for example
because a content blocker stops the download, starts nothing and causes no error.

The caller gives the loader of the SDK, such as `() => import('@sentry/react')`. Put the call in a
branch on the inlined DSN or key, so that a build with no value has no SDK chunk.

## Time limit

Each relay waits 10 seconds for the start of an answer from upstream, and then answers 504.
