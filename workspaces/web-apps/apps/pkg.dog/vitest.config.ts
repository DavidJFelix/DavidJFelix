import {defineConfig} from 'vitest/config'

// Minimal standalone test config -- does not load the Nuxt environment, so unit
// tests stay fast. Switch to @nuxt/test-utils if tests need Nuxt auto-imports.
export default defineConfig({
  test: {
    include: ['app/**/*.test.ts', 'shared/**/*.test.ts'],
    exclude: ['**/*.e2e.test.ts', '**/node_modules/**'],
    // The app has no unit tests now: the relays and the client start-up moved to
    // @davidjfelix/observability-nuxt, which tests them. The runner and the
    // thresholds stay for the first test, over the files it loads.
    passWithNoTests: true,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'text-summary'],
      thresholds: {statements: 100, branches: 90, functions: 100, lines: 100},
    },
  },
})
