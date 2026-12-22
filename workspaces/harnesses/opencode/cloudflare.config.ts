import {bindings, defineConfig, exports} from 'cf/config'

// A local run gets the value of a declared secret from .dev.vars or from the
// process environment. A deploy fails if a declared secret is not set, and
// production has a value only for OPENROUTER_API_KEY, which cf keeps. So only
// the local modes declare these. The smoke test (bin/smoke.ts) builds with
// `--mode smoke`.
const localSecrets = {
  OPENROUTER_API_KEY: bindings.secret(),
  OPENROUTER_BASE_URL: bindings.secret(),
  SMOKE_TEST: bindings.secret(),
}

export default defineConfig(({mode}) => ({
  worker: {
    name: 'revision-city-harness-opencode',
    entrypoint: './src/index.ts',
    compatibilityDate: '2026-12-01',
    compatibilityFlags: ['nodejs_compat'],
    // revision.city reaches the Worker only through its Durable Object binding,
    // so the Worker has no public host.
    workersDev: false,
    previewUrls: false,
    exports: {
      ReviewAgent: exports.durableObject({storage: 'sqlite'}),
    },
    observability: {
      logs: {enabled: true, destinations: ['honeycomb-logs']},
      traces: {enabled: true, destinations: ['honeycomb-traces']},
    },
    env: mode === 'production' ? {} : localSecrets,
  },
}))
