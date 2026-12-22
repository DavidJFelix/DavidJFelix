### chore(tooling): awaits inside loops are lint errors

`eslint/no-await-in-loop` leaves the oxlint warn list and runs at `error`, and all 64 findings are
fixed:

- Stream reads use `for await`. In revision.city, the patch stream is now an async generator of
  files, through a `streamChunks` helper that reads by hand in browsers without stream iteration.
- Pagination, retries, readiness polling, and the patch fallback chain use recursion. Each step
  starts only after the one before it.
- Independent work runs at once with `Promise.all`: file reads, duplicate comment deletes, smoke
  routes and probes, sitemap pages in their own tabs, and og card checks.

Two disables remain, each for a caveat that the rule's documentation names (see `linting.md`).
