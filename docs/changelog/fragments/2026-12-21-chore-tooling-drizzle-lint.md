### chore(tooling): oxlint runs the Drizzle lint rules

The two members that use Drizzle (monicandavid.com and revision.city) load `eslint-plugin-drizzle`
0.2.3 as an oxlint JS plugin. Its two rules run at `error`: `enforce-delete-with-where` and
`enforce-update-with-where`. They report a `delete` or an `update` that has no `.where(...)` and so
changes every row of the table. The rules are in `.config/oxlint-drizzle.jsonc`, which each member's
`.oxlintrc.jsonc` extends, as for Panda. The rules check only calls on an object named `db`, the
name of every Drizzle database object in the repo. Without that option, they also report `delete` on
a `Map` or a `Set` (30 such calls in revision.city).

The plugin loads `@typescript-eslint/utils` at runtime, but declares it only as a dev dependency. A
`packageExtensions` entry in the root `package.json` declares it, so the isolated linker gives the
plugin its own link. The rules found nothing: every Drizzle `delete` and `update` in the repo
already has a `where`.
