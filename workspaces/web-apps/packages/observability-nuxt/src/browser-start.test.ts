import {expect, test, vi} from 'vitest'

const DSN = 'https://public@o42.ingest.us.sentry.io/789'

const sdk = vi.hoisted(() => ({
  sentryLoaded: vi.fn<() => void>(),
  sentryInit: vi.fn<(options: Record<string, unknown>) => void>(),
  postHogLoaded: vi.fn<() => void>(),
  postHogInit: vi.fn<(key: string, options: Record<string, unknown>) => void>(),
}))

vi.mock('@sentry/browser', () => {
  sdk.sentryLoaded()
  return {init: sdk.sentryInit, browserTracingIntegration: () => ({name: 'browser tracing'})}
})

vi.mock('posthog-js', () => {
  sdk.postHogLoaded()
  return {default: {init: sdk.postHogInit}}
})

// Each test gets its own modules, because the core starts each tool once per module.
async function startInBrowser(config: Record<string, unknown>) {
  vi.stubEnv('SSR', false)
  vi.stubGlobal('location', {origin: 'https://site.test'})
  vi.resetModules()
  const {startBrowserObservability} = await import('./browser-start')
  startBrowserObservability({$config: {public: config}})
  await vi.dynamicImportSettled()
}

test('starts Sentry with browser tracing, the tunnel, and the Vite mode as environment', async () => {
  vi.stubEnv('MODE', 'production')

  await startInBrowser({sentryDsn: DSN, posthogKey: ''})

  expect(sdk.sentryInit).toHaveBeenCalledWith(
    expect.objectContaining({
      dsn: DSN,
      tunnel: '/bugs',
      environment: 'production',
      integrations: [{name: 'browser tracing'}],
    }),
  )
  expect(sdk.postHogLoaded).not.toHaveBeenCalled()
})

test('starts PostHog with the key of the runtime config', async () => {
  await startInBrowser({sentryDsn: '', posthogKey: 'phc_key'})

  expect(sdk.postHogInit).toHaveBeenCalledWith(
    'phc_key',
    expect.objectContaining({api_host: 'https://site.test/diag'}),
  )
  expect(sdk.sentryLoaded).not.toHaveBeenCalled()
})

test('loads no SDK when the runtime config has no DSN and no key', async () => {
  await startInBrowser({})

  expect(sdk.sentryLoaded).not.toHaveBeenCalled()
  expect(sdk.postHogLoaded).not.toHaveBeenCalled()
})

test('starts nothing on the server', async () => {
  vi.resetModules()
  const {startBrowserObservability} = await import('./browser-start')

  vi.stubEnv('SSR', true)
  startBrowserObservability({$config: {public: {sentryDsn: DSN, posthogKey: 'phc_key'}}})
  await vi.dynamicImportSettled()

  expect(sdk.sentryLoaded).not.toHaveBeenCalled()
  expect(sdk.postHogLoaded).not.toHaveBeenCalled()
})
