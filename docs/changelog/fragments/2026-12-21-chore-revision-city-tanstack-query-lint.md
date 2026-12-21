### chore(revision.city): lint TanStack Query code with its oxlint plugin

revision.city now loads `@tanstack/eslint-plugin-query` as an oxlint JS plugin, and all eight of its
rules are at error. No file imports `@tanstack/react-query` yet, so the rules report nothing today.
They check the first TanStack Query code that the app gets. `no-void-query-fn` reads the TypeScript
type checker, which oxlint does not give JS plugins. Until oxlint does, that rule reports nothing.
