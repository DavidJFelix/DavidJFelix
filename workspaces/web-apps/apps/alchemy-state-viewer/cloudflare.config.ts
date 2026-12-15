import {bindings, defineConfig} from 'cf/config'

// Intentionally served from workers.dev only -- this is a personal
// infrastructure dashboard, not a public site. All runtime configuration is
// committed here (the bindings below); see .dev.vars.example for local dev. The
// app does no authentication of its own: the deployed worker sits behind
// Cloudflare Access on its workers.dev route.
//
// The worker gets a local value from .dev.vars (see .dev.vars.example) only for
// a declared secret, and a deploy fails if a declared secret is not set. So this
// config declares the token override only in the `development` mode, which
// `vite dev` uses.
export default defineConfig(({mode}) => ({
  worker: {
    name: 'alchemy-state-viewer',
    compatibilityDate: '2026-12-01',
    compatibilityFlags: ['nodejs_compat'],
    // Logs and traces go to Grafana Cloud through the observability
    // destinations that the account sets in the dashboard.
    observability: {
      logs: {enabled: true, destinations: ['2026-aug-16-grafana-cloud-logs']},
      traces: {enabled: true, destinations: ['2026-aug-16-grafana-cloud-traces']},
    },
    env: {
      // Not a secret: the URL is derivable from the account's workers.dev
      // subdomain, and the store is protected by its bearer token, not
      // obscurity.
      ALCHEMY_STATE_URL: bindings.text('https://alchemy-state-store.nullserve.workers.dev'),
      // The state-store bearer token is read from the secret the alchemy
      // bootstrap already keeps in the account Secrets Store -- the value is
      // never copied into this worker's own secrets, and rotation is picked up
      // automatically. `storeId` is the account's Secrets Store id: dashboard ->
      // Secrets Store.
      ALCHEMY_STATE_TOKEN_SECRET: bindings.secretsStoreSecret({
        storeId: '32c9c129106d4fd0a12015a4eded9fb6',
        secretName: 'AlchemyStateStoreToken',
      }),
      // Worker-to-worker on the same zone cannot use global fetch (Cloudflare
      // error 1042, surfaced as HTTP 404) -- requests to the state store worker
      // go through this service binding instead, staying inside Cloudflare.
      ALCHEMY_STATE_STORE: bindings.worker({worker: 'alchemy-state-store'}),
      ASSETS: bindings.assets(),
      // The local-dev override for the bearer token. The deployed worker reads
      // the token through the Secrets Store binding above instead.
      ...(mode === 'development' ? {ALCHEMY_STATE_TOKEN: bindings.secret()} : {}),
    },
  },
}))
