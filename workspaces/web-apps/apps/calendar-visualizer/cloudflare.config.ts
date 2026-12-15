import {bindings, defineConfig} from 'cf/config'

export default defineConfig({
  worker: {
    name: 'calendar-visualizer',
    // The worker entry of the @astrojs/cloudflare adapter. Only the on-demand
    // routes (src/pages/bugs.ts, src/pages/diag) run in the worker. The assets
    // serve the prerendered pages without the worker.
    entrypoint: '@astrojs/cloudflare/entrypoints/server',
    compatibilityDate: '2026-12-01',
    compatibilityFlags: ['nodejs_compat'],
    // The adapter reads the assets through this binding.
    env: {
      ASSETS: bindings.assets(),
    },
    // Logs and traces go to Grafana Cloud through the observability
    // destinations that the account sets in the dashboard.
    observability: {
      logs: {enabled: true, destinations: ['2026-aug-16-grafana-cloud-logs']},
      traces: {enabled: true, destinations: ['2026-aug-16-grafana-cloud-traces']},
    },
  },
})
