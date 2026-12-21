### chore(tooling): unsafe type assertions are lint errors

`typescript/no-unsafe-type-assertion` leaves the oxlint warn list and runs at `error`. Its findings
are fixed without a disable comment. Untrusted JSON (API responses, request bodies, frontmatter, the
bin scripts' tool output) is now parsed with zod schemas. Narrowing uses type guards, `in` checks,
and `find` over typed lists. Test fixtures are typed in full, and a mock fetch fits a narrower
`FetchLike` parameter.
