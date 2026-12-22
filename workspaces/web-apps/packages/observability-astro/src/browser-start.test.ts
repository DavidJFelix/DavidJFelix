import {expect, test, vi} from 'vitest'

const DSN = 'https://public@o42.ingest.us.sentry.io/789'

const sdk = vi.hoisted(() => ({
  sentryLoaded: vi.fn<() => void>(),
  sentryInit: vi.fn<(options: Record<string, unknown>) => void>(),
  postHogLoaded: vi.fn<() => void>(),
  postHogInit: vi.fn<(key: string, options: Record<string, unknown>) => void>(),
}))

vi.mock('@sentry/astro', () => {
  sdk.sentryLoaded()
  return {init: sdk.sentryInit, browserTracingIntegration: () => ({name: 'browser tracing'})}
})

vi.mock('posthog-js', () => {
  sdk.postHogLoaded()
  return {default: {init: sdk.postHogInit}}
})

// Each test gets its own modules, because the core starts each tool once per module.
async function freshBrowserStart() {
  vi.stubGlobal('location', {origin: 'https://site.test'})
  vi.resetModules()
  return import('./browser-start')
}

test('starts Sentry with the tunnel, browser tracing and the build environment', async () => {
  vi.stubEnv('PUBLIC_SENTRY_DSN', DSN)
  vi.stubEnv('PUBLIC_SENTRY_ENVIRONMENT', 'staging')
  const {startSentryInBrowser} = await freshBrowserStart()

  startSentryInBrowser()
  await vi.dynamicImportSettled()

  expect(sdk.sentryInit).toHaveBeenCalledWith(
    expect.objectContaining({
      dsn: DSN,
      tunnel: '/bugs',
      environment: 'staging',
      integrations: [{name: 'browser tracing'}],
    }),
  )
})

test('uses production as the Sentry environment when the build has none', async () => {
  vi.stubEnv('PUBLIC_SENTRY_DSN', DSN)
  vi.stubEnv('PUBLIC_SENTRY_ENVIRONMENT', undefined)
  const {startSentryInBrowser} = await freshBrowserStart()

  startSentryInBrowser()
  await vi.dynamicImportSettled()

  expect(sdk.sentryInit).toHaveBeenCalledWith(expect.objectContaining({environment: 'production'}))
})

test('starts PostHog with the key of the build', async () => {
  vi.stubEnv('PUBLIC_POSTHOG_KEY', 'phc_key')
  const {startPostHogInBrowser} = await freshBrowserStart()

  startPostHogInBrowser()
  await vi.dynamicImportSettled()

  expect(sdk.postHogInit).toHaveBeenCalledWith(
    'phc_key',
    expect.objectContaining({api_host: 'https://site.test/diag'}),
  )
})

test('loads no SDK when the build has no DSN and no key', async () => {
  vi.stubEnv('PUBLIC_SENTRY_DSN', '')
  vi.stubEnv('PUBLIC_POSTHOG_KEY', '')
  const {startPostHogInBrowser, startSentryInBrowser} = await freshBrowserStart()

  startSentryInBrowser()
  startPostHogInBrowser()
  await vi.dynamicImportSettled()

  expect(sdk.sentryLoaded).not.toHaveBeenCalled()
  expect(sdk.postHogLoaded).not.toHaveBeenCalled()
})

test('the Sentry init file that the integration adds to each page starts Sentry', async () => {
  vi.stubEnv('PUBLIC_SENTRY_DSN', DSN)
  vi.resetModules()

  await import('./sentry-client-init')
  await vi.dynamicImportSettled()

  expect(sdk.sentryInit).toHaveBeenCalledWith(expect.objectContaining({dsn: DSN}))
})
