### feat(web-apps): let the flags package keep overrides anywhere

`@davidjfelix/flags` no longer decides where flag overrides live. On the server, `resolveFlags`
takes a list of sources, and the first source that sets a flag wins. In the browser,
`saveFlagOverride` and `readFlagOverrides` take a store, which is any object with `read` and
`write`. The package has standard ones, each on its own subpath: a cookie source and store, a
`Set-Cookie` helper for a server, a header source, a local storage store, a `fetch` that sends the
overrides in the `x-flag-overrides` header, and WebSocket message helpers. The package has no side
effects, so a bundler keeps only the parts that an app imports. The `./browser` subpath is gone.
revision.city reads the cookie as before.
