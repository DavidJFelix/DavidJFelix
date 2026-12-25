import react from '@vitejs/plugin-react'
import {defineConfig} from 'vitest/config'

// Standalone test config -- intentionally does not load the app's Start/devtools
// Vite plugins, so unit tests stay fast and isolated from the router runtime.
export default defineConfig({
  plugins: [react()],
  resolve: {tsconfigPaths: true},
  test: {
    // Testing Library cleans up after each test only when Vitest gives it a global afterEach.
    globals: true,
    // The file name picks the environment: `*.test.tsx` and `*.dom.test.ts` run
    // in jsdom, and the other `*.test.ts` files run in node.
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: ['src/**/*.test.ts'],
          exclude: ['src/**/*.dom.test.ts', '**/*.e2e.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'dom',
          environment: 'jsdom',
          include: ['src/**/*.test.tsx', 'src/**/*.dom.test.ts'],
        },
      },
    ],
    // Playwright specs (*.e2e.test.ts) are driven by Playwright, not Vitest.
    exclude: ['**/*.e2e.test.ts', '**/node_modules/**'],
    // Undo spies, env stubs and global stubs before each test, so a failed test leaves no state behind.
    // cSpell:words unstub -- Vitest option names
    restoreMocks: true,
    unstubEnvs: true,
    unstubGlobals: true,
    // @pierre/icons ships ESM with imports that have no file extension, which
    // Node cannot load. Vite transforms the package so that the imports resolve.
    server: {deps: {inline: ['@pierre/icons']}},
    // The coverage gate covers the unit-tested logic. The build and the smoke test
    // exercise the route glue, the flags loader and the client bootstrap instead.
    coverage: {
      provider: 'v8',
      include: [
        'src/lib/**',
        'src/accounts/lib/**',
        'src/observability/config.ts',
        'src/reviews/lib/**',
        'src/inbox/lib/**',
        'src/semantic-diff/lib/**',
        'src/sign-in/lib/**',
        'src/flags/{flags,resolve-flags}.ts',
        'src/diffs/lib/{annotation,base-moved-on-text,codeberg-diff-file-endpoint,codeberg-diff-source,constants,diff-file-expansion,diff-file-load-error,diff-share-text,get-patch-viewer-href,github-access-remedy,github-app-budget,github-app-installations,github-auth,github-compare-status-endpoint,github-diff-file-endpoint,github-diff-source,github-token-exchange,gutter-detector,loader-error,normalize-github-path,nullish,pull-request-reference,read-limited-text,resolve-diffs-viewer-route,return-path,site,status-panel-text,theme-names,types,worker-failure}.ts',
        'src/diffs/lib/theme/chrome-theme-props.ts',
        'src/**/state/*-store.ts',
        'src/symbols/lib/{change-presentation,code-symbol,diff-symbols,language-registry,symbol-declaration}.ts',
        'src/symbols/lib/languages/{css,java,markdown,php,python,rust}.ts',
      ],
      reporter: ['text', 'text-summary'],
      thresholds: {statements: 100, branches: 90, functions: 100, lines: 100},
    },
  },
})
