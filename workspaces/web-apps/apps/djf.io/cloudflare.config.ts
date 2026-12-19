import {bindings, defineConfig} from 'cf/config'

export default defineConfig({
  worker: {
    name: 'djf-io',
    // The handler of the @astrojs/cloudflare adapter, wrapped with the Markdown
    // for Agents content negotiation (src/lib/markdown-for-agents.ts). The
    // on-demand relays at /bugs and /diag render here. The worker gets the
    // prerendered pages from the assets, and converts them to markdown if the
    // request asks for it.
    entrypoint: './src/worker.ts',
    compatibilityDate: '2026-12-01',
    compatibilityFlags: ['nodejs_compat'],
    domains: ['djf.io', 'www.djf.io'],
    // The pr-<N> preview alias (cd-preview) needs preview URLs. If this is
    // unset, a deploy of a worker with custom domains turns them off. Preview
    // URLs do not change production routing.
    previewUrls: true,
    assets: {
      // Markdown for Agents negotiates on the Accept header, which only the
      // worker can see, so page requests must reach it instead of being served
      // straight from assets. The negated prefixes are pure static files (hashed
      // bundles, fonts, images, the search index) that can never negotiate to
      // markdown; they keep bypassing the worker entirely. The "!/@fs/*",
      // "!/@id/*", "!/@vite/*", "!/src/*", "!/Users/*", and "!/node_modules/*"
      // negations are dev-only: the vite plugin honors these rules in dev too,
      // and vite serves module scripts, CSS, and /_image source files from those
      // prefixes -- routed into the worker they 404 and no client JS runs. None
      // exist as pages or assets in production, so there the patterns only turn
      // the styled 404 page into a plain asset 404 for probes of those paths.
      runWorkerFirst: [
        '/*',
        '!/_astro/*',
        '!/@fs/*',
        '!/@id/*',
        '!/@vite/*',
        '!/src/*',
        '!/Users/*',
        '!/node_modules/*',
        '!/pagefind/*',
        '!/og/*',
        '!/favicon.svg',
        '!/robots.txt',
      ],
    },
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
