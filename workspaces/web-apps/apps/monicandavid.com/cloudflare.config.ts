import {bindings, defineConfig} from 'cf/config'

// Settings both workers share. Each mode below returns a complete worker:
// nothing is inherited between them.
const shared = {
  compatibilityDate: '2026-12-01',
  compatibilityFlags: ['nodejs_compat'],
  // Logs and traces go to Grafana Cloud through the observability
  // destinations that the account sets in the dashboard.
  observability: {
    logs: {enabled: true, destinations: ['2026-aug-16-grafana-cloud-logs']},
    traces: {enabled: true, destinations: ['2026-aug-16-grafana-cloud-traces']},
  },
}

// Bindings both workers share.
const sharedEnv = {
  ASSETS: bindings.assets(),
  // The HS256 key that signs the session cookie (src/lib/server/session.ts):
  // 32 or more random bytes. A new key signs every visitor out. Production and
  // the dev worker each hold their own key (`cf workers secrets update`), and
  // the key of the dev worker is a throwaway. Locally the key comes from
  // .dev.vars (see .dev.vars.example), or from the environment if there is no
  // .dev.vars. A deploy fails if the worker does not have the key.
  SESSION_SECRET: bindings.secret(),
  // The deployed version's id, for the share card route.
  CF_VERSION_METADATA: bindings.versionMetadata(),
}

export default defineConfig(({mode}) => {
  // The dev worker, which a build with `--mode dev` selects. Per-PR previews
  // upload as versions of it, never of production. Main deploys it with
  // production, so its stable host tracks the codebase
  // (bin/plan-affected-apps.ts, `devMode`). It holds its own SESSION_SECRET,
  // and the same throwaway value is the Depot CI secret
  // E2E_SESSION_SECRET_MONICANDAVID_COM, which lets the preview e2e run mint
  // sessions this worker accepts. Production's key never leaves production.
  // This worker has no D1 until it gets its own database; nothing reads DB
  // yet, so previews work without.
  if (mode === 'dev') {
    return {
      worker: {
        ...shared,
        // The plan registry builds the pr-<N> preview URL from this name.
        name: 'monicandavid-com-dev',
        workersDev: true,
        previewUrls: true,
        env: sharedEnv,
      },
    }
  }
  return {
    worker: {
      ...shared,
      name: 'monicandavid-com',
      domains: ['monicandavid.com', 'www.monicandavid.com'],
      // PR previews upload to the dev worker, so the production worker serves
      // only its custom domains and has no workers.dev preview URLs.
      previewUrls: false,
      env: {
        ...sharedEnv,
        // The D1 database behind src/lib/server/db/schema.ts. drizzle-kit
        // writes its migrations to drizzle/ (`mise run db:generate`); the
        // production deploy applies them before `cf deploy`. D1 database
        // `monicandavid-com`, by id only: Cloudflare does not keep a binding's
        // database name, so with a name cf stops the deploy after a secret
        // update.
        DB: bindings.d1({id: 'c9a92d20-9a49-4608-ae06-efc48d934cd3'}),
      },
    },
  }
})
