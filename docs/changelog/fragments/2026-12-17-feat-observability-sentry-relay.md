### feat(observability): add the shared Sentry relay

The new `@davidjfelix/observability` package starts with the first-party Sentry relay that the web
apps copy today as the tunnel at `/bugs`, and with the two route constants that the client SDKs use.
No app imports it yet. The PostHog relay, the framework adapters and the move of each app come in
the next pull requests.

The relay reads the envelope as bytes, at most 1 MiB plus 64 KiB, and forwards the same bytes. It
forwards only to the Sentry project of the app's own DSN. With no DSN it forwards nothing and
answers 404. If Sentry does not answer in 10 seconds, the relay answers 504.
