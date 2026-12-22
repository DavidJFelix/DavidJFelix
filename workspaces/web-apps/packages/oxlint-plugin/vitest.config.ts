import {defineConfig} from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      exclude: ['src/**/*.test.*', 'src/test-rule.ts'],
      reporter: ['text', 'text-summary'],
      thresholds: {statements: 100, branches: 100, functions: 100, lines: 100},
    },
  },
})
