import {defineConfig} from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // Undo spies, env stubs and global stubs before each test, so a failed test leaves no state behind.
    // cSpell:words unstub -- Vitest option names
    restoreMocks: true,
    unstubEnvs: true,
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
