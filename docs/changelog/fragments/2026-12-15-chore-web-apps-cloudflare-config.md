### chore(web-apps): move the Workers apps to cloudflare.config.ts and the cf CLI

The `@cloudflare/vite-plugin` 2, `@astrojs/cloudflare` 15, and `@sveltejs/adapter-cloudflare` 10
majors land together, because both adapters depend on the new plugin. The new plugin reads a
`cloudflare.config.ts` instead of `wrangler.toml` and builds a Build Output into
`.cloudflare/output`. The new `cf` CLI deploys that output. So ten apps change their `wrangler.toml`
for a `cloudflare.config.ts` and drop wrangler: alchemy-state-viewer, calendar-visualizer,
davidjfelix.com, djf.io, forzamonica.com, monicandavid.com, onvibes.org, ravrun, revision.city, and
startchi.com. Worker names, routes, bindings, the compatibility date, and the preview aliases do not
change. pkg.dog (Nitro) and f311x (Alchemy) do not use the plugin, so they keep `wrangler.toml` and
wrangler.

The dev workers of monicandavid.com and revision.city were wrangler environments. They are now the
`dev` mode of the config, so a dev deploy or preview builds with `--mode dev`. The deploy matrix now
gives each app its CLI and build mode. It deploys with `cf deploy --prebuilt` and applies the D1
migrations with `cf d1 migrations apply`, which keeps wrangler's `d1_migrations` table. The preview
action uploads with `cf workers versions create --prebuilt --preview-alias pr-<N>`. The smoke
scripts and Playwright configs boot `vite preview` or `astro preview` on the built worker in
workerd, not `wrangler dev`. revision.city generates its `Env` type with `cf workers types` into the
gitignored `.cloudflare/types/`, so the committed `worker-configuration.d.ts` is gone.
`check-runtime-pins` reads `compatibilityDate` from each `cloudflare.config.ts`.

Some local behavior changes. A local secret now has to be declared with `bindings.secret()`, and a
deploy fails when a declared secret is not set on the worker. So each app declares its optional
local-only secrets in the `development` mode only, and reads them from `.dev.vars` in `vite dev` or
in a preview of a `--mode development` build. `SESSION_SECRET` is now a declared secret of both
monicandavid.com workers, so a deploy fails when it is not set. Renovate now puts `cf` in the
Cloudflare group, and puts the adapter majors in that group too.

ravrun now runs the worker first for `/diag`, `/bugs`, and `/og/*`, so a browser navigation to them
no longer gets the SPA shell.
