import {bindings, defineConfig} from 'cf/config'

// The worker gets a local value from .dev.vars only for a declared secret, and
// a deploy fails if a declared secret is not set. So this config declares the
// optional secret only in the `development` mode, which `vite dev` uses.
export default defineConfig(({mode}) => ({
  worker: {
    name: 'forzamonica-com',
    // The custom entry wraps the TanStack Start handler with `withSentry` from
    // @sentry/cloudflare. Server-side Sentry reads VITE_PUBLIC_SENTRY_DSN, which
    // the build inlines, and does nothing until the DSN is set.
    entrypoint: './src/server.ts',
    compatibilityDate: '2026-12-01',
    compatibilityFlags: ['nodejs_compat'],
    // forzamonica.com is not registered yet, so the worker serves from its
    // workers.dev URL. When the account has the zone (GitHub issue #223), add
    // `domains: ['forzamonica.com', 'www.forzamonica.com']`.
    // Logs and traces go to Grafana Cloud through the observability
    // destinations that the account sets in the dashboard.
    observability: {
      logs: {enabled: true, destinations: ['2026-aug-16-grafana-cloud-logs']},
      traces: {enabled: true, destinations: ['2026-aug-16-grafana-cloud-traces']},
    },
    env: {
      // mock.shop is the hosted mock Storefront API of Shopify: the full schema,
      // with no store or token. To move to the real store, set this to
      // https://<store>.myshopify.com/api/<version>/graphql.json. Then set the
      // SHOPIFY_STOREFRONT_PUBLIC_TOKEN secret (`cf workers secrets update`).
      SHOPIFY_STOREFRONT_API_URL: bindings.text('https://mock.shop/api'),
      // The deployed version's id, for the share card route.
      CF_VERSION_METADATA: bindings.versionMetadata(),
      // The signup form on the landing page calls the Loops (loops.so) Contacts
      // API. If the LOOPS_API_KEY secret is not set (`cf workers secrets update`,
      // or `.dev.vars` locally), each signup shows the error state of the form.
      ...(mode === 'development' ? {LOOPS_API_KEY: bindings.secret()} : {}),
    },
  },
}))
