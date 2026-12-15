### feat(web-apps): add a shared flags package and use it in revision.city

The new `@davidjfelix/flags` package hides unfinished features behind flags, for any web app in the
repo. An app lists each flag with its default for each environment: local, preview and production. A
visitor can turn a flag on or off for themselves with the `flag-overrides` cookie, on every host,
production included. The package core reads the cookie from a request and has no framework
dependency. The `./browser` subpath writes the cookie, and the `./react` subpath gives a provider
and a `useIsFlagOn` hook. A flag hides interface only and never protects data, because anyone can
set the cookie.

revision.city is the first app to use it. Its flags are in `src/flags/flags.ts`, and the root route
loads them on the server once for each page load. So the server render and the first client render
agree, and a flagged part of a page never appears late. The first flag, `semantic-diff-tab`, is on
locally and in previews and off in production; nothing reads it yet.
