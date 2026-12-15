import {defineConfig, devices} from '@playwright/test'

// Runs against either a deployed per-PR preview (PREVIEW_URL set by
// .depot/workflows/cd-preview-djf-io.yml) or a local production boot (no
// PREVIEW_URL) for authoring/checking baselines and the behavioral suite.
const PORT = 4321
const PREVIEW_URL = process.env.PREVIEW_URL
const BASE_URL = PREVIEW_URL ?? `http://127.0.0.1:${PORT}`

export default defineConfig({
  testDir: './src',
  testMatch: '**/*.e2e.test.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [['github'], ['html', {open: 'never'}]] : 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: {...devices['Desktop Chrome']},
    },
  ],
  // Nothing to boot when pointed at a deployed preview.
  webServer: PREVIEW_URL
    ? undefined
    : {
        // Boot the built worker + static assets in workerd via `astro preview`:
        // the @astrojs/cloudflare adapter serves the build output through the
        // Cloudflare vite plugin, so the tunnel endpoint resolves. Spawn the
        // astro binary directly so Playwright's teardown kills workerd along
        // with it; `--ignore-lock` keeps the server in the foreground.
        command: `./node_modules/.bin/astro preview --host 127.0.0.1 --port ${PORT} --ignore-lock`,
        url: BASE_URL,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
})
