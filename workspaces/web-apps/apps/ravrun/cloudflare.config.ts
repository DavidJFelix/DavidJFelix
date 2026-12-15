import {bindings, defineConfig} from 'cf/config'

export default defineConfig({
  worker: {
    name: 'ravrun',
    // The custom entry wraps the TanStack Start handler with `withSentry` from
    // @sentry/cloudflare, which needs nodejs_compat. The Start server runs in
    // SPA mode. It renders the SPA shell that the build prerenders. It also
    // serves the PostHog proxy at /diag, the Sentry tunnel at /bugs, and the OG
    // card at /og/default.png (src/routes/{diag,bugs,og}).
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
    // index.html. A browser navigation to a path with no asset, such as an SPA
    // deep link, gets index.html. The paths in `runWorkerFirst` go to the worker
    // first. With this list, every other GET or HEAD request to a path with no
    // asset gets index.html, not only a navigation. So the list names each
    // worker route: /diag, /bugs, and the OG card that link scrapers fetch.
    // Refer to
    // https://developers.cloudflare.com/workers/static-assets/routing/single-page-application/#advanced-routing-control.
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/diag', '/diag/*', '/bugs', '/bugs/*', '/og/*'],
    },
    // Logs and traces go to Grafana Cloud through the observability
    // destinations that the account sets in the dashboard.
    observability: {
      logs: {enabled: true, destinations: ['2026-aug-16-grafana-cloud-logs']},
      traces: {enabled: true, destinations: ['2026-aug-16-grafana-cloud-traces']},
    },
    env: {
      ASSETS: bindings.assets(),
    },
  },
})
