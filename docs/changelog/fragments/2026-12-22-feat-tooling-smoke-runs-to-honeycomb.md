### feat(tooling): log each production smoke check run in Honeycomb

After each `smoke production` step of the web-apps deploy, pass or fail, `bin/smoke-url.ts` now
sends one event to the Honeycomb dataset `production-smoke`. The event gives the app, the URL, the
commit, the result, the most attempts that one route or probe used, and the seconds from the first
request to the last answer. A failed run also gives its first problem. So a query can show how long
each app takes to pass after a deploy, and how often it fails.

The step reads the ingest key from the Depot secret `HONEYCOMB_INGEST_KEY`, and the key selects the
Honeycomb environment. Without the key the step sends nothing, and previews send nothing. A failed
send does not change the result of the step.
