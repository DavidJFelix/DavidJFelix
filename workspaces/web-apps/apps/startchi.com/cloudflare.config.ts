import {bindings, defineConfig} from 'cf/config'

export default defineConfig({
  worker: {
    name: 'startchi-com',
    // The custom entry wraps the TanStack Start handler with `withSentry` from
    // @sentry/cloudflare. Server-side Sentry reads VITE_PUBLIC_SENTRY_DSN, which
    // the build inlines, and does nothing until the DSN is set.
    entrypoint: './src/server.ts',
    compatibilityDate: '2026-12-01',
    compatibilityFlags: ['nodejs_compat'],
    domains: ['startchi.com', 'www.startchi.com'],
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
    env: {
      // The deployed version's id, for the share card route.
      CF_VERSION_METADATA: bindings.versionMetadata(),
    },
  },
})
