import {createRequire} from 'node:module'
import {dirname} from 'node:path'
import {defineConfig} from 'vitest/config'

const nitroH3 = dirname(createRequire(import.meta.resolve('nitropack')).resolve('h3/package.json'))

export default defineConfig({
  test: {
    environment: 'node',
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
    projects: [
      {
        extends: true,
        test: {name: 'unit', include: ['src/**/*.test.ts']},
      },
      {
        // Nuxt points each h3 import in server code to the copy that Nitro uses.
        extends: true,
        resolve: {alias: {h3: nitroH3}},
        test: {name: 'nitro-h3', include: ['src/server-routes.test.ts']},
      },
    ],
  },
})
