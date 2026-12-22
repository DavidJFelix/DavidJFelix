import {defineConfig} from 'vitest/config'

export default defineConfig({
  test: {
    // Testing Library cleans up after each test only when Vitest gives it a global afterEach.
    globals: true,
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    // Undo global stubs before each test, so a failed test leaves no state behind.
    // cSpell:words unstub -- Vitest option name
    unstubGlobals: true,
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      exclude: ['src/**/*.test.*'],
      reporter: ['text', 'text-summary'],
      thresholds: {statements: 100, branches: 100, functions: 100, lines: 100},
    },
  },
})
