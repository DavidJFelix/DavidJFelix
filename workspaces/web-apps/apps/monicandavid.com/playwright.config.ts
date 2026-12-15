import {defineConfig, devices} from '@playwright/test'

// monicandavid.com's visual-regression suite. It runs against either:
//   - a deployed per-PR preview (PREVIEW_URL set by cd-preview-monicandavid-com.yml), or
//   - a local production boot (no PREVIEW_URL) for writing/checking baselines.
//
// The local boot serves the built SvelteKit adapter worker under workerd via
// `vite preview` -- the same boot bin/smoke-local.ts uses. The spec lives in
// e2e/ (outside src/routes/) so neither SvelteKit nor Vitest picks it up.
const PORT = Number(process.env.PLAYWRIGHT_PORT ?? 4327)
const PREVIEW_URL = process.env.PREVIEW_URL
const BASE_URL = PREVIEW_URL ?? `http://127.0.0.1:${PORT}`

// The session-cookie specs (e2e/admin.e2e.test.ts) mint tokens with the
// worker's SESSION_SECRET. The local boot is handed a throwaway one below and
// the specs read it from E2E_SESSION_SECRET. A local .dev.vars file replaces
// the environment as the source of local secrets, so the local boot needs no
// .dev.vars file. A preview is a version of the dev worker
// (cloudflare.config.ts, `dev` mode), whose own throwaway key reaches the
// suite as the same variable from the Depot secret
// E2E_SESSION_SECRET_MONICANDAVID_COM; the signed specs skip when it is absent.
// Production's key is never involved.
const LOCAL_SESSION_SECRET = 'local-playwright-session-secret-not-for-deployment'
if (!PREVIEW_URL) {
  process.env.E2E_SESSION_SECRET ??= LOCAL_SESSION_SECRET
}

export default defineConfig({
  testDir: './e2e',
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
  projects: [{name: 'chromium', use: {...devices['Desktop Chrome']}}],
  // Nothing to boot when pointed at a deployed preview.
  webServer: PREVIEW_URL
    ? undefined
    : {
        // Spawn the vite binary directly (not via `bun x`) so Playwright's
        // teardown kills workerd instead of a wrapper that outlives it.
        command: `node_modules/.bin/vite preview --port ${PORT} --host 127.0.0.1`,
        url: BASE_URL,
        env: {SESSION_SECRET: process.env.E2E_SESSION_SECRET ?? LOCAL_SESSION_SECRET},
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
})
