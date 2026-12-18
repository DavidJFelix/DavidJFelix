import {bindings, defineConfig} from 'cf/config'

export default defineConfig({
  worker: {
    name: 'ravrun',
    // The custom entry wraps the TanStack Start handler with `withSentry` from
    // @sentry/cloudflare, which needs nodejs_compat. The Start server runs in
    // SPA mode. It serves the prerendered shell for client routes, the PostHog
    // proxy at /diag, and the Sentry tunnel at /bugs (src/routes/{diag,bugs}).
    entrypoint: './src/server.ts',
    compatibilityDate: '2026-12-01',
    compatibilityFlags: ['nodejs_compat'],
    domains: ['ravrun.com', 'rav.run'],
    // The pr-<N> preview alias (cd-preview) needs preview URLs. If this is
    // unset, a deploy of a worker with custom domains turns them off: a
    // production deploy once did that and broke CD Preview ravrun. Preview URLs
    // do not change production routing.
    previewUrls: true,
    // The assets are the client build, with the prerendered SPA shell as
    // index.html. A path with no asset, such as an SPA deep link, gets
    // index.html.
    assets: {
      notFoundHandling: 'single-page-application',
      // These are the worker routes in src/routes/{bugs,diag,og}. Without this
      // list, Cloudflare answers a browser navigation (Sec-Fetch-Mode:
      // navigate) to them with the shell, and only fetches get to the worker.
      // With a list, the assets answer every other path, also for a fetch.
      runWorkerFirst: ['/bugs', '/diag/*', '/og/default.png'],
    },
    // Logs and traces go to Grafana Cloud through the observability
    // destinations that the account sets in the dashboard.
    observability: {
      logs: {enabled: true, destinations: ['2026-aug-16-grafana-cloud-logs']},
      traces: {enabled: true, destinations: ['2026-aug-16-grafana-cloud-traces']},
    },
    env: {
      ASSETS: bindings.assets(),
      // The deployed version's id, for the share card route.
      CF_VERSION_METADATA: bindings.versionMetadata(),
    },
  },
})
