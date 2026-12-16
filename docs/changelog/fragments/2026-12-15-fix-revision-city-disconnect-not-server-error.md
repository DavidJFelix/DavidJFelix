### fix(revision.city): do not report a request that the visitor left as a server error

When a visitor disconnects before an answer, TanStack Start stops the request with the abort reason
and answers 500. Nobody receives that answer and the route did not fail, but the worker reported it
to Sentry as a server error (REVISION-CITY-B, `GET /api/inbox answered 500`). The worker now skips
the report when the request signal is aborted.
