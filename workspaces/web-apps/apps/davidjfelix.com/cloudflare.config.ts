import {bindings, defineConfig} from 'cf/config'

export default defineConfig({
  worker: {
    name: 'davidjfelix-com',
    // The worker entry of the @astrojs/cloudflare adapter. Only the on-demand
    // routes (the relays at /bugs and /diag, and src/pages/og) run in the
    // worker. The assets serve the prerendered pages without the worker.
    entrypoint: '@astrojs/cloudflare/entrypoints/server',
    compatibilityDate: '2026-12-01',
    compatibilityFlags: ['nodejs_compat'],
    domains: ['davidjfelix.com', 'www.davidjfelix.com'],
    // The pr-<N> preview alias (cd-preview) needs preview URLs. If this is
    // unset, a deploy of a worker with custom domains turns them off. Preview
    // URLs do not change production routing.
    previewUrls: true,
    // The adapter reads the assets through this binding.
    env: {
      ASSETS: bindings.assets(),
      // The deployed version's id, for the share card route.
      CF_VERSION_METADATA: bindings.versionMetadata(),
    },
    // Logs and traces go to Grafana Cloud through the observability
    // destinations that the account sets in the dashboard.
    observability: {
      logs: {enabled: true, destinations: ['2026-aug-16-grafana-cloud-logs']},
      traces: {enabled: true, destinations: ['2026-aug-16-grafana-cloud-traces']},
    },
  },
})
