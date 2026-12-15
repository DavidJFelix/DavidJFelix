# @davidjfelix/flags

Flags for unfinished features in the web apps. Each app lists its flags, and each flag has a default
for each environment: `local` (the dev server), `preview` (a pull request preview) and `production`.
A visitor can turn a flag on or off for themselves with the `flag-overrides` cookie, in every
environment. The override wins over the default for that visitor only.

A flag hides unfinished UI. It does not protect data or an action, because anyone can set the
cookie. A feature that needs access control checks access on the server, apart from its flag.

The apps import the TypeScript source, so the package has no build step.

| Subpath     | Contents                                                                       |
| ----------- | ------------------------------------------------------------------------------ |
| `.`         | The flag types, the cookie codec, and `resolveFlags` for a `Request`. No DOM.  |
| `./browser` | `saveFlagOverride`, which writes the cookie through the Cookie Store API.      |
| `./react`   | `createFlagHooks`, which makes a `FlagsProvider` and `useIsFlagOn` for an app. |

## Use in an app

1. List the flags in one file, `as const satisfies FlagDefinitions<string>`, and export
   `type FlagName = keyof typeof FLAGS`. When a feature is done, delete its flag, and the type
   checker finds each read that is left.
2. Decide the environment of a request. The package does not know how an app builds its previews.
3. On the server, call `resolveFlags({request, definitions, environment})` once for each page load.
   It gives a list of flag names. Give the list to the page, so that the server render and the first
   client render agree and a flagged part of a page never appears late.
4. In a React app, call `createFlagHooks<FlagName>()` once and export `FlagsProvider` and
   `useIsFlagOn`. Wrap the app in `FlagsProvider` with the list from step 3.
5. To let a visitor set their own flags, call `saveFlagOverride` from a page, then reload it.

In a test, wrap a component in `FlagsProvider` with the flags that it needs. In a Playwright test,
add the cookie with `context.addCookies`, its value from `encodeFlagOverrides<FlagName>({...})`.
