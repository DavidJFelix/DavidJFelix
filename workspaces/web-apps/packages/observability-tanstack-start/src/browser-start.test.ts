import {createRootRoute, createRouter} from '@tanstack/react-router'
import {expect, test, vi} from 'vitest'
import type {StartBrowserObservabilityOptions} from './browser-start'

const DSN = 'https://public@o42.ingest.us.sentry.io/789'

const sdk = vi.hoisted(() => ({
  sentryLoaded: vi.fn<() => void>(),
  sentryInit: vi.fn<(options: Record<string, unknown>) => void>(),
  routerIntegration: vi.fn<(router: unknown) => object>(() => ({name: 'router tracing'})),
  postHogLoaded: vi.fn<() => void>(),
  postHogInit: vi.fn<(key: string, options: Record<string, unknown>) => void>(),
}))

vi.mock('@sentry/react', () => {
  sdk.sentryLoaded()
  return {init: sdk.sentryInit, tanstackRouterBrowserTracingIntegration: sdk.routerIntegration}
})

vi.mock('posthog-js', () => {
  sdk.postHogLoaded()
  return {default: {init: sdk.postHogInit}}
})

const router = createRouter({routeTree: createRootRoute()})

// Each test gets its own modules, because the core starts each tool once per module.
async function startInBrowser(options: Partial<StartBrowserObservabilityOptions> = {}) {
  vi.stubEnv('SSR', false)
  vi.stubGlobal('location', {origin: 'https://app.test'})
  vi.resetModules()
  const {startBrowserObservability} = await import('./browser-start')
  startBrowserObservability({router, ...options})
  await vi.dynamicImportSettled()
}

test('starts Sentry with the router integration and the tunnel', async () => {
  vi.stubEnv('VITE_PUBLIC_SENTRY_DSN', DSN)
  vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', '')
  const beforeSend = vi.fn<NonNullable<StartBrowserObservabilityOptions['beforeSend']>>()

  await startInBrowser({environment: 'dev', beforeSend})

  expect(sdk.routerIntegration).toHaveBeenCalledWith(router)
  expect(sdk.sentryInit).toHaveBeenCalledWith(
    expect.objectContaining({
      dsn: DSN,
      tunnel: '/bugs',
      environment: 'dev',
      integrations: [{name: 'router tracing'}],
      beforeSend,
    }),
  )
  expect(sdk.postHogLoaded).not.toHaveBeenCalled()
})

test('starts PostHog with the key of the build', async () => {
  vi.stubEnv('VITE_PUBLIC_SENTRY_DSN', '')
  vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', 'phc_key')

  await startInBrowser()

  expect(sdk.postHogInit).toHaveBeenCalledWith(
    'phc_key',
    expect.objectContaining({api_host: 'https://app.test/diag'}),
  )
  expect(sdk.sentryLoaded).not.toHaveBeenCalled()
})

test('loads no SDK when the build has no DSN and no key', async () => {
  vi.stubEnv('VITE_PUBLIC_SENTRY_DSN', '')
  vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', '')

  await startInBrowser()

  expect(sdk.sentryLoaded).not.toHaveBeenCalled()
  expect(sdk.postHogLoaded).not.toHaveBeenCalled()
})

test('starts nothing on the server', async () => {
  vi.stubEnv('VITE_PUBLIC_SENTRY_DSN', DSN)
  vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', 'phc_key')
  vi.resetModules()
  const {startBrowserObservability} = await import('./browser-start')

  vi.stubEnv('SSR', true)
  startBrowserObservability({router})
  await vi.dynamicImportSettled()

  expect(sdk.sentryLoaded).not.toHaveBeenCalled()
  expect(sdk.postHogLoaded).not.toHaveBeenCalled()
})

test('uses the Vite mode as the default Sentry environment', async () => {
  vi.stubEnv('VITE_PUBLIC_SENTRY_DSN', DSN)
  vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', '')
  vi.stubEnv('MODE', 'production')

  await startInBrowser()

  expect(sdk.sentryInit).toHaveBeenCalledWith(expect.objectContaining({environment: 'production'}))
})
