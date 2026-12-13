### chore(tooling): one compatibility date for every Worker, and no engines.node

The 14 Worker configs used four compatibility dates (2026-04-29, 2026-05-01, 2026-06-01 and
2026-12-01), and nothing kept them in step. All of them, and f311x's Alchemy and Playwright copies,
now use 2026-12-01. The date has one source, `COMPATIBILITY_DATE` in `bin/check-runtime-pins.ts`,
and `mise run check:runtime-pins` in `ci-repo.yml` fails when a config states another date. A Worker
that cannot use the date yet goes in the script's named exceptions.
`mise run check:runtime-pins:fix` writes a new date into every config and regenerates
revision.city's Worker types. The tooling standard gives the steps to move the date.

The `engines.node` fields in djf.io, ravrun and the two joy-of-react projects are gone. They said
`>=22` and `>=24` while mise pins Node 26, and nothing read or enforced them. The same check now
fails on a `package.json` that declares one, so the mise pin stays the only Node version.
