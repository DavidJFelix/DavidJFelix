# @davidjfelix/flags

Flags for unfinished features in the web apps. Each app lists its flags, and each flag has a default
for each environment: `local` (the dev server), `preview` (a pull request preview) and `production`.
A visitor can turn a flag on or off for themselves with a flag override. The override wins over the
default for that visitor only.

The package does not decide where overrides live. A server reads them from a request through
sources, and a browser keeps them in a store. The package has standard sources and stores for
cookies, headers, local storage and WebSocket messages, and an app can write its own store.

A flag hides unfinished UI. It does not protect data or an action, because anyone can set an
override. A feature that needs access control checks access on the server, apart from its flag.

The apps import the TypeScript source, so the package has no build step. Each subpath is its own
module, and the package has no side effects, so a bundler keeps only the parts that an app imports.

| Subpath           | Contents                                                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `.`               | Flag types, the override codec, `resolveFlags`, `evaluateFlags`, and `saveFlagOverride` and `readFlagOverrides` for any store. |
| `./cookie`        | `fromCookie` (source), `cookieOverrideStore` (Cookie Store API) and `flagOverridesSetCookie` for a server response.            |
| `./header`        | `fromHeader`, a source for the `x-flag-overrides` header.                                                                      |
| `./local-storage` | `localStorageOverrideStore`, which also takes `sessionStorage`.                                                                |
| `./fetch`         | `createFlagFetch`, a `fetch` that sends the overrides of the stores in the header.                                             |
| `./websocket`     | `toFlagOverridesMessage` and `readFlagOverridesMessage`.                                                                       |
| `./react`         | `createFlagHooks`, which makes a `FlagsProvider` and `useIsFlagOn` for an app.                                                 |

## Use in an app

1. List the flags in one file, `as const satisfies FlagDefinitions<string>`, and export
   `type FlagName = keyof typeof FLAGS`. When a feature is done, delete its flag, and the type
   checker finds each read that is left.
2. Decide the environment of a request. The package does not know how an app builds its previews.
3. On the server, call `resolveFlags({request, definitions, environment, sources})` once for each
   page load, for example with `sources: [fromHeader(), fromCookie()]`. When two sources set the
   same flag, the first source wins. It gives a list of flag names. Give the list to the page, so
   that the server render and the first client render agree and a flagged part of a page never
   appears late.
4. In a React app, call `createFlagHooks<FlagName>()` once and export `FlagsProvider` and
   `useIsFlagOn`. Wrap the app in `FlagsProvider` with the list from step 3.
5. To let a visitor set their own flags, call `saveFlagOverride` with a store from a page.

## Pick a store

- **A cookie** (`cookieOverrideStore`, or `flagOverridesSetCookie` when the server saves it): the
  browser sends it on page loads and on the site's own requests, so a server render sees it. Reload
  the page after a save.
- **Local storage or your own store**: the server never sees it. In a page that renders in the
  browser only, await `readFlagOverrides` and give the result to `evaluateFlags`. To tell a server,
  send requests with `createFlagFetch` and read them with `fromHeader`. A browser cannot add a
  header to a page load, so the first server render of a page still uses the defaults.
- **A WebSocket**: a browser cannot add headers to it, so the client sends
  `toFlagOverridesMessage(overrides)` after it connects, and the server reads each message with
  `readFlagOverridesMessage`.

A store is any object with `read()` and `write(value)`, where the value is the encoded overrides and
`write(undefined)` removes them.

## Test

In a test, wrap a component in `FlagsProvider` with the flags that it needs. In a Playwright test,
add the cookie with `context.addCookies`, or the header with `extraHTTPHeaders`, its value from
`encodeFlagOverrides<FlagName>({...})`.
