### refactor(web-apps): pin each shared dependency once in the root catalog

Each dependency that two or more workspace members declare now has one exact version in the root
`workspaces.catalog`, and every member references it as `catalog:`. The catalog grew from 34 to 67
entries. Before this change, react had four ranges, and react-dom, zod, and posthog-js had three
each. f311x and the calendar visualizer also used their own ranges for `@cloudflare/vite-plugin` and
the React types, although the catalog already had them. Each new entry has the version that
`bun.lock` already resolved, so the only resolution change is `@fontsource/inter` 5.3.0 to 5.3.1 in
the og package.

`typescript` has two named catalogs: `typescript-6` for the apps whose framework checker needs the
TypeScript JS compiler API (the Astro, Svelte, and Nuxt apps), and `typescript-7` for every other
member. The Renovate hold below 7 now matches the `typescript-6` catalog, not a list of app paths.
The JSONata custom manager reads the named catalogs too. The Renovate bun manager also reads both
kinds of catalog now, so the hold names the dependency type that each manager gives.

The new `@davidjfelix/tsconfig` package holds the compiler options that the Vite apps and the shared
packages had copied into each file. f311x, forzamonica.com, onvibes.org, revision.city,
startchi.com, ravrun, og, and theme extend it. ravrun had its own short config and now gets the full
strict set. The new options found one unused callback parameter in its plan generator, which is now
removed.
