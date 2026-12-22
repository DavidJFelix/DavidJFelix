import type {AstroIntegration} from 'astro'
import {expect, test, vi} from 'vitest'
import {type ObservabilitySetupParams, observability} from './integration'

const sentryIntegration = vi.hoisted(() =>
  vi.fn<(options: Record<string, unknown>) => AstroIntegration>(() => ({
    name: '@sentry/astro',
    hooks: {},
  })),
)

vi.mock('@sentry/astro/integration', () => ({sentryAstro: sentryIntegration}))

function runSetup() {
  const injectRoute = vi.fn<ObservabilitySetupParams['injectRoute']>()
  const injectScript = vi.fn<ObservabilitySetupParams['injectScript']>()
  const updateConfig = vi.fn<ObservabilitySetupParams['updateConfig']>()
  observability().hooks['astro:config:setup']({injectRoute, injectScript, updateConfig})
  return {injectRoute, injectScript, updateConfig}
}

function sentryOptions() {
  return sentryIntegration.mock.calls[0]?.[0]
}

test('serves both relays on demand', () => {
  const {injectRoute} = runSetup()

  expect(injectRoute.mock.calls.map(([route]) => route)).toEqual([
    {
      pattern: '/bugs',
      entrypoint: '@davidjfelix/observability-astro/sentry-relay-route',
      prerender: false,
    },
    {
      pattern: '/diag/[...path]',
      entrypoint: '@davidjfelix/observability-astro/posthog-relay-route',
      prerender: false,
    },
  ])
})

test('adds the Sentry browser SDK with the package init file when the build has a DSN', () => {
  vi.stubEnv('PUBLIC_SENTRY_DSN', 'https://public@o42.ingest.us.sentry.io/789')

  const {updateConfig} = runSetup()

  expect(updateConfig).toHaveBeenCalledWith({integrations: [{name: '@sentry/astro', hooks: {}}]})
  expect(sentryOptions()).toEqual(
    expect.objectContaining({
      enabled: {client: true, server: false},
      clientInitPath: expect.stringMatching(/sentry-client-init\.ts$/),
      telemetry: false,
    }),
  )
})

test('keeps the Sentry SDK off when the build has no DSN', () => {
  vi.stubEnv('PUBLIC_SENTRY_DSN', ' ')

  runSetup()

  expect(sentryOptions()).toEqual(
    expect.objectContaining({enabled: {client: false, server: false}}),
  )
})

test('uploads source maps only when the build has a token, an org and a project', () => {
  vi.stubEnv('SENTRY_AUTH_TOKEN', 'token')
  vi.stubEnv('SENTRY_ORG', 'org')
  vi.stubEnv('SENTRY_PROJECT', '')

  runSetup()
  vi.stubEnv('SENTRY_PROJECT', 'project')
  runSetup()

  expect(sentryIntegration.mock.calls[0]?.[0]).toEqual(
    expect.objectContaining({sourcemaps: {disable: true}}),
  )
  expect(sentryIntegration.mock.calls[1]?.[0]).toEqual(
    expect.objectContaining({org: 'org', project: 'project', authToken: 'token'}),
  )
})

test('adds the PostHog start-up script to each page only when the build has a key', () => {
  vi.stubEnv('PUBLIC_POSTHOG_KEY', '')
  const keyless = runSetup()
  vi.stubEnv('PUBLIC_POSTHOG_KEY', 'phc_key')
  const keyed = runSetup()

  expect(keyless.injectScript).not.toHaveBeenCalled()
  expect(keyed.injectScript).toHaveBeenCalledWith(
    'page',
    expect.stringContaining("from '@davidjfelix/observability-astro/browser'"),
  )
})
