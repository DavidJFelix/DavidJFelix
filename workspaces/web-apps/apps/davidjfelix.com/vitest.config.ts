/// <reference types="vitest/config" />
import {getViteConfig} from 'astro/config'

export default getViteConfig({
  test: {
    include: ['src/**/*.test.ts'],
    exclude: ['**/*.e2e.test.ts', '**/node_modules/**'],
    // The app has no unit tests now: the relays moved to
    // @davidjfelix/observability-astro, and smoke/e2e exercise the on-demand
    // routes. The runner and the thresholds stay for the first test, over the
    // files it loads.
    passWithNoTests: true,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'text-summary'],
      thresholds: {statements: 100, branches: 90, functions: 100, lines: 100},
    },
  },
})
