### feat(revision.city): add flags for unfinished features

revision.city gets flags. `src/flags/flags.ts` lists each flag with its default for each
environment: local (`vite dev`), preview (the dev worker and the pull request previews) and
production. A visitor can turn a flag on or off for themselves with the `flag-overrides` cookie, on
every host, production included. The root route loads the flags on the server once for each page
load. So the server render and the first client render agree, and a flagged part of a page never
appears late. A component reads a flag with `useIsFlagOn`, a server route with `resolveFlags`. The
first flag, `semantic-diff-tab`, is on locally and in previews and off in production; nothing reads
it yet. The cookie parser moves from the GitHub sign-in module to `src/lib/cookies.ts`, so the
sign-in and the flags read cookies the same way.
