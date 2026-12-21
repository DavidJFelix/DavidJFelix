### chore(tooling): oxlint runs the TanStack Router lint rules

The seven members that use TanStack Router (f311x, forzamonica.com, onvibes.org, ravrun,
revision.city, startchi.com, and observability-tanstack-start) load `@tanstack/eslint-plugin-router`
1.163.0 as an oxlint JS plugin. Its three rules that need no type information run at `error`:
`create-route-property-order`, `no-unselected-router-state`, and `route-param-names`. The rules are
in `.config/oxlint-tanstack-router.jsonc`, which each member's `.oxlintrc.jsonc` extends, as for
Panda. The fourth rule, `prefer-structural-sharing`, needs type information, which oxlint JS plugins
do not get.

The three findings were all `create-route-property-order`. TanStack Router infers the types of some
route options from the options before them. So the root routes of forzamonica.com and revision.city
now declare `loader` before `head`, and the revision.city `/diffs/$` route declares `loaderDeps`
before `beforeLoad`.

This change does not add `@tanstack/eslint-plugin-start`, because both of its rules need type
information.
