import {POSTHOG_PROXY_PREFIX, SENTRY_TUNNEL_ROUTE} from './routes'

/** The options of `Sentry.init` that are the same in each app. */
export interface SentryStartOptions {
  dsn: string
  tunnel: string
  tracesSampleRate: number
}

/** The params of {@link startSentry}. */
export interface StartSentryParams<SentrySdk> {
  /** The public DSN of the app's project. A blank DSN starts nothing. */
  dsn: string | undefined
  /** Loads the Sentry SDK of the framework, for example `() => import('@sentry/react')`. */
  loadSentry: () => Promise<SentrySdk>
  /** Calls `init` of the loaded SDK with `options` and the options of the framework. */
  initSentry: (sdk: SentrySdk, options: SentryStartOptions) => void
}

let sentryStart: Promise<boolean> | undefined

/**
 * Loads and starts Sentry in the browser once per page, with the tunnel at `SENTRY_TUNNEL_ROUTE`.
 * The promise is true if Sentry started. It is false for a blank DSN or an SDK that did not load,
 * for example when a content blocker stops the download.
 */
export function startSentry<SentrySdk>({
  dsn,
  loadSentry,
  initSentry,
}: StartSentryParams<SentrySdk>): Promise<boolean> {
  const trimmedDsn = dsn?.trim()
  if (!trimmedDsn) {
    return Promise.resolve(false)
  }
  sentryStart ??= loadSentry().then(
    (sdk) => {
      initSentry(sdk, {dsn: trimmedDsn, tunnel: SENTRY_TUNNEL_ROUTE, tracesSampleRate: 1})
      return true
    },
    () => false,
  )
  return sentryStart
}

/** The options of `posthog.init` that are the same in each app. */
export interface PostHogStartOptions {
  api_host: string
  ui_host: string
  persistence: 'memory'
  person_profiles: 'identified_only'
  autocapture: false
  capture_pageview: true
  capture_pageleave: true
  disable_session_recording: true
}

/** The part of the posthog-js client that {@link startPostHog} calls. */
export interface PostHogClient {
  init(key: string, options: PostHogStartOptions): unknown
}

/** The params of {@link startPostHog}. */
export interface StartPostHogParams {
  /** The project API key. A blank key starts nothing. */
  key: string | undefined
  /** Loads posthog-js, for example `() => import('posthog-js').then((module) => module.default)`. */
  loadPostHog: () => Promise<PostHogClient>
}

let postHogStart: Promise<boolean> | undefined

/**
 * Loads and starts PostHog in the browser once per page, through the relay under
 * `POSTHOG_PROXY_PREFIX`, with no cookies and no storage. The promise is true if PostHog started.
 * It is false for a blank key or an SDK that did not load.
 */
export function startPostHog({key, loadPostHog}: StartPostHogParams): Promise<boolean> {
  const trimmedKey = key?.trim()
  if (!trimmedKey) {
    return Promise.resolve(false)
  }
  postHogStart ??= loadPostHog().then(
    (posthog) => {
      posthog.init(trimmedKey, {
        api_host: `${location.origin}${POSTHOG_PROXY_PREFIX}`,
        // The toolbar and the links in the app go to PostHog itself.
        ui_host: 'https://us.posthog.com',
        // With no cookies and no storage, the site needs no consent banner.
        persistence: 'memory',
        person_profiles: 'identified_only',
        autocapture: false,
        capture_pageview: true,
        capture_pageleave: true,
        disable_session_recording: true,
      })
      return true
    },
    () => false,
  )
  return postHogStart
}
