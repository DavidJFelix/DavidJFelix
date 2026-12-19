# @davidjfelix/smoke

The smoke check of the web apps. A smoke check proves that a built app serves: each route gives a
complete production page, and each client asset that the page names serves too. The local check
before a merge starts the server of an app's production build and runs this contract against it.

The apps import the TypeScript source, so the package has no build step.

| Subpath   | Contents                                                                                                                                   |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `.`       | `checkRoute`, the contract for one route, `DEV_ENTRY`, and `fetchSameOrigin`, which follows redirects only on the same origin              |
| `./local` | `runLocalSmoke`, which starts the server of a build, checks it and stops it, and the boots `vitePreview`, `astroPreview` and `wranglerDev` |

## The contract

`checkRoute` fails a route when one of these is true:

- The page or an asset redirects to another origin, for example to the Cloudflare Access login page,
  or redirects more than 5 times. The check follows only redirects on the same origin, so the
  `headers` never go to another origin.
- The page or an asset answers with an error status.
- The page is not a complete HTML document.
- The page names `DEV_ENTRY`, so it is a dev-mode build (the f311x outage of 2026-06-11).
- The page names no JS or CSS file on its own origin. A file on another origin is not fetched.
- An asset answers with an HTML page. A single-page app or a catch-all route answers a missing file
  with its page and 200.
- With `immutableAssets`, an asset has no `immutable` in its Cache-Control.

## Local smoke check

An app's `bin/smoke-local.ts` calls `runLocalSmoke` with its settings, and its `smoke` task builds
first:

```ts
process.exit(
  await runLocalSmoke({
    boot: vitePreview,
    port: 4389,
    routes: ['/', '/diffs'],
    buildOutput: '.cloudflare/output/v1/config.json',
  }),
)
```

`SMOKE_PORT` and `SMOKE_ROUTES` (comma-separated) replace the port and the routes. Each app has its
own port, so two smoke checks never use the same one. `checks` adds checks that run with the routes,
for example of a backend route. The server stops after every run, also after a failure, and a failed
run prints the end of the server output.
