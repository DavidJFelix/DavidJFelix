import {expect, test, vi} from 'vitest'
import type {PostHogClient, SentryStartOptions} from './browser'

const DSN = 'https://public@o42.ingest.us.sentry.io/789'

// A content blocker or a deploy that removed the chunk makes the dynamic import fail like this.
function failedImport(): Promise<never> {
  return Promise.reject(new TypeError('Failed to fetch dynamically imported module'))
}

// Each test gets its own module, because a module starts each tool once.
async function freshBrowser() {
  vi.resetModules()
  return import('./browser')
}

function sentryParams() {
  const sdk = {name: 'sentry-sdk'}
  return {
    sdk,
    loadSentry: vi.fn<() => Promise<object>>(() => Promise.resolve(sdk)),
    initSentry: vi.fn<(sdk: object, options: SentryStartOptions) => void>(),
  }
}

function postHogParams() {
  const posthog = {init: vi.fn<PostHogClient['init']>()}
  return {posthog, loadPostHog: vi.fn<() => Promise<PostHogClient>>(() => Promise.resolve(posthog))}
}

test.each([undefined, '', '  '])('starts no Sentry for the DSN %j', async (dsn) => {
  const {startSentry} = await freshBrowser()
  const {loadSentry, initSentry} = sentryParams()

  await expect(startSentry({dsn, loadSentry, initSentry})).resolves.toBe(false)

  expect(loadSentry).not.toHaveBeenCalled()
})

test('starts Sentry with the tunnel and the trimmed DSN', async () => {
  const {startSentry} = await freshBrowser()
  const {sdk, loadSentry, initSentry} = sentryParams()

  await expect(startSentry({dsn: ` ${DSN} `, loadSentry, initSentry})).resolves.toBe(true)

  expect(initSentry).toHaveBeenCalledWith(sdk, {dsn: DSN, tunnel: '/bugs', tracesSampleRate: 1})
})

test('starts Sentry once when the app starts it twice', async () => {
  const {startSentry} = await freshBrowser()
  const {loadSentry, initSentry} = sentryParams()

  await Promise.all([
    startSentry({dsn: DSN, loadSentry, initSentry}),
    startSentry({dsn: DSN, loadSentry, initSentry}),
  ])

  expect(loadSentry).toHaveBeenCalledTimes(1)
  expect(initSentry).toHaveBeenCalledTimes(1)
})

test('skips Sentry without a rejection when the SDK does not load', async () => {
  const {startSentry} = await freshBrowser()
  const {initSentry} = sentryParams()
  await expect(startSentry({dsn: DSN, loadSentry: failedImport, initSentry})).resolves.toBe(false)

  expect(initSentry).not.toHaveBeenCalled()
})

test.each([undefined, '', '  '])('starts no PostHog for the key %j', async (key) => {
  const {startPostHog} = await freshBrowser()
  const {loadPostHog} = postHogParams()

  await expect(startPostHog({key, loadPostHog})).resolves.toBe(false)

  expect(loadPostHog).not.toHaveBeenCalled()
})

test('starts PostHog through the relay on this origin, with no cookies or storage', async () => {
  vi.stubGlobal('location', {origin: 'https://app.test'})
  const {startPostHog} = await freshBrowser()
  const {posthog, loadPostHog} = postHogParams()

  await expect(startPostHog({key: ' phc_key ', loadPostHog})).resolves.toBe(true)

  expect(posthog.init).toHaveBeenCalledWith(
    'phc_key',
    expect.objectContaining({
      api_host: 'https://app.test/diag',
      persistence: 'memory',
      disable_session_recording: true,
    }),
  )
})

test('starts PostHog once when the app starts it twice', async () => {
  vi.stubGlobal('location', {origin: 'https://app.test'})
  const {startPostHog} = await freshBrowser()
  const {posthog, loadPostHog} = postHogParams()

  await Promise.all([
    startPostHog({key: 'phc_key', loadPostHog}),
    startPostHog({key: 'phc_key', loadPostHog}),
  ])

  expect(loadPostHog).toHaveBeenCalledTimes(1)
  expect(posthog.init).toHaveBeenCalledTimes(1)
})

test('skips PostHog without a rejection when the SDK does not load', async () => {
  const {startPostHog} = await freshBrowser()
  await expect(startPostHog({key: 'phc_key', loadPostHog: failedImport})).resolves.toBe(false)
})
