import {bindings, defineConfig} from 'cf/config'

// The worker gets a local value from .dev.vars only for a declared secret, and
// a deploy fails if a declared secret is not set. So this config declares the
// optional secret only in the `development` mode, which `vite dev` uses.
export default defineConfig(({mode}) => ({
  worker: {
    name: 'onvibes-org',
    // The custom entry wraps the TanStack Start handler with `withSentry` from
    // @sentry/cloudflare. Server-side Sentry reads VITE_PUBLIC_SENTRY_DSN, which
    // the build inlines, and does nothing until the DSN is set.
    entrypoint: './src/server.ts',
    compatibilityDate: '2026-12-01',
    compatibilityFlags: ['nodejs_compat'],
    domains: ['onvibes.org', 'www.onvibes.org'],
    // The pr-<N> preview alias (cd-preview) needs preview URLs. If this is
    // unset, a deploy of a worker with custom domains turns them off. Preview
    // URLs do not change production routing.
    previewUrls: true,
    // Logs and traces go to Grafana Cloud through the observability
    // destinations that the account sets in the dashboard.
    observability: {
      logs: {enabled: true, destinations: ['2026-aug-16-grafana-cloud-logs']},
      traces: {enabled: true, destinations: ['2026-aug-16-grafana-cloud-traces']},
    },
    // The chat route (src/routes/api/chat.ts) talks to OpenRouter with the
    // OPENROUTER_API_KEY secret (`cf workers secrets update`). Until it is set
    // the route answers 503 and the shell shows that chat is not set up.
    env: mode === 'development' ? {OPENROUTER_API_KEY: bindings.secret()} : {},
  },
}))
