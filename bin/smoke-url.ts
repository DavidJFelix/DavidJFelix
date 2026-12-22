#!/usr/bin/env bun
// Generic URL-based smoke gate for the wrangler apps' per-PR previews and
// production deploys. The deployed sibling of each app's bin/smoke-local.ts:
// instead of booting a local production server, it points the SAME contract
// (`checkRoute` from @davidjfelix/smoke) at a deployed URL. A route passes when
// it serves a complete page with no dev-mode entry that names at least one JS
// or CSS file on its own origin, every such file serves as a file, and no
// request redirects to another origin. Each route gets a few attempts to cover
// transient blips. A preview waits for its new hostname first
// (bin/await-url-ready.ts). A production deploy sets more attempts, because
// Cloudflare serves the old and the new version together for a time.
// Parameterized by SMOKE_URL (base) + SMOKE_ROUTES so one implementation covers
// every app.
//
// SMOKE_PROBES (optional) is a JSON list of requests that must answer one exact
// status, for example a route that must refuse an unsigned request. A probe
// sends no credential and never prints the response body.
//
// SMOKE_SENTRY_DSN (optional): when the check fails, the script sends one event
// to that Sentry project. SMOKE_HONEYCOMB_KEY (optional): after each run, pass
// or fail, the script sends one event to the Honeycomb dataset
// `production-smoke`. Both events give the app (SMOKE_APP) and the commit
// (SMOKE_RELEASE). A failed send does not change the exit code.
//
// Usage: SMOKE_URL=https://pr-1-app.acct.workers.dev SMOKE_ROUTES=/,/about bun bin/smoke-url.ts
//
// A host behind Cloudflare Access needs CF_ACCESS_CLIENT_ID / CF_ACCESS_CLIENT_SECRET
// (a service token) or every fetch lands on the login page -- reported as such,
// never as a passing 200. See bin/cloudflare-access.ts.

import {type SmokeFetch, checkRoute} from '@davidjfelix/smoke'
import * as z from 'zod'
import {accessHeaders} from './cloudflare-access'
import {sendHoneycombEvent} from './honeycomb-event'
import {type SentryEvent, sendSentryEvent} from './sentry-event'

export interface SmokeProbe {
  readonly method: string
  readonly path: string
  readonly status: number
  // Text the response body must contain. The body itself is never printed.
  readonly bodyIncludes?: string
}

export interface CheckProbeParams {
  readonly base: string
  readonly probe: SmokeProbe
  readonly fetch: SmokeFetch
}

export const probeName = (probe: SmokeProbe): string => `${probe.method} ${probe.path}`

// Returns the problem, or null when the probe answers its exact status and,
// if set, its body contains `bodyIncludes`.
export async function checkProbe({base, probe, fetch}: CheckProbeParams): Promise<string | null> {
  const res = await fetch(new URL(probe.path, base), {
    method: probe.method,
    signal: AbortSignal.timeout(15_000),
  })
  if (res.status !== probe.status) {
    return `${probeName(probe)} -> HTTP ${res.status}, wanted HTTP ${probe.status}`
  }
  if (probe.bodyIncludes !== undefined && !(await res.text()).includes(probe.bodyIncludes)) {
    return `${probeName(probe)} -> HTTP ${res.status} without the expected body text`
  }
  return null
}

export interface RetryCheckParams {
  readonly check: () => Promise<string | null>
  readonly attempts: number
  readonly retryDelayMs: number
  readonly sleep: (ms: number) => Promise<unknown>
  readonly logRetry?: (line: string) => void
}

export interface RetryCheckResult {
  // The problem of the last attempt, or null on a pass.
  readonly problem: string | null
  readonly attemptsUsed: number
}

// Runs `check` until it passes or the attempts run out.
export async function retryCheck({
  check,
  attempts,
  retryDelayMs,
  sleep,
  logRetry,
}: RetryCheckParams): Promise<RetryCheckResult> {
  if (attempts < 1) {
    return {problem: 'unreachable', attemptsUsed: 0}
  }
  let problem: string | null
  try {
    problem = await check()
  } catch (err) {
    problem = err instanceof Error ? err.message : String(err)
  }
  if (problem === null || attempts === 1) {
    return {problem, attemptsUsed: 1}
  }
  logRetry?.(`retry after: ${problem} (attempts left: ${attempts - 1})`)
  await sleep(retryDelayMs)
  const rest = await retryCheck({check, attempts: attempts - 1, retryDelayMs, sleep, logRetry})
  return {...rest, attemptsUsed: rest.attemptsUsed + 1}
}

export interface SmokeFailureEventParams {
  readonly app: string
  readonly url: string
  readonly release: string | undefined
  readonly attempts: number
  readonly problems: ReadonlyArray<string>
}

// One fingerprint, so each failed run of an app adds an event to one issue.
export const smokeFailureEvent = ({
  app,
  url,
  release,
  attempts,
  problems,
}: SmokeFailureEventParams): SentryEvent => ({
  message: ['Production smoke check failed', ...problems].join('\n'),
  environment: 'production',
  release,
  fingerprint: ['production-smoke-check'],
  tags: {app},
  extra: {url, attempts, problems},
})

export interface SmokeRunFieldsParams {
  readonly app: string
  readonly url: string
  readonly release: string | undefined
  readonly attemptsUsed: number
  readonly secondsWaited: number
  readonly problems: ReadonlyArray<string>
}

export const smokeRunFields = ({
  app,
  url,
  release,
  attemptsUsed,
  secondsWaited,
  problems,
}: SmokeRunFieldsParams): Record<string, string | number> => ({
  app,
  url,
  ...(release === undefined ? {} : {sha: release}),
  result: problems.length === 0 ? 'pass' : 'fail',
  attempts_used: attemptsUsed,
  seconds_waited: Math.round(secondsWaited * 10) / 10,
  ...(problems[0] === undefined ? {} : {first_problem: problems[0]}),
})

if (import.meta.main) {
  const base = process.env.SMOKE_URL
  if (!base) {
    console.error('::error::SMOKE_URL must be set to the base URL to smoke')
    process.exit(1)
  }
  const routes = (process.env.SMOKE_ROUTES ?? '/').split(',')
  const probes: readonly SmokeProbe[] = z
    .array(
      z.object({
        method: z.string(),
        path: z.string(),
        status: z.number(),
        bodyIncludes: z.string().optional(),
      }),
    )
    .parse(JSON.parse(process.env.SMOKE_PROBES || '[]'))
  const retry = {
    attempts: Number(process.env.SMOKE_ATTEMPTS ?? 5),
    retryDelayMs: Number(process.env.SMOKE_RETRY_DELAY_MS ?? 5_000),
    sleep: Bun.sleep,
    logRetry: console.log,
  }
  const headers = accessHeaders(process.env)

  const startedAt = performance.now()
  // Routes and probes are independent, so they all run at once.
  const results = await Promise.all([
    ...routes.map(async (route) => ({
      ...(await retryCheck({...retry, check: () => checkRoute({base, route, fetch, headers})})),
      passed: `OK: ${new URL(route, base).href} serves a working bundle`,
    })),
    ...probes.map(async (probe) => ({
      ...(await retryCheck({...retry, check: () => checkProbe({base, probe, fetch})})),
      passed: `OK: ${probeName(probe)} answers HTTP ${probe.status}`,
    })),
  ])
  const secondsWaited = (performance.now() - startedAt) / 1000
  const failures: Array<string> = []
  for (const {problem, passed} of results) {
    if (problem === null) {
      console.log(passed)
    } else {
      failures.push(problem)
    }
  }

  if (failures.length > 0) {
    for (const failure of failures) {
      console.error(`::error::smoke test failed — ${failure}`)
    }
  } else {
    console.log(`all ${routes.length} route(s) serve a working bundle`)
    if (probes.length > 0) {
      console.log(`all ${probes.length} probe(s) answer as expected`)
    }
  }

  const run = {
    app: process.env.SMOKE_APP || new URL(base).host,
    url: base,
    release: process.env.SMOKE_RELEASE || undefined,
    problems: failures,
  }
  const dsn = process.env.SMOKE_SENTRY_DSN
  const honeycombKey = process.env.SMOKE_HONEYCOMB_KEY
  const reports = await Promise.all([
    dsn && failures.length > 0
      ? sendSentryEvent({
          dsn,
          event: smokeFailureEvent({...run, attempts: retry.attempts}),
          fetch,
        }).then((sent) =>
          'eventId' in sent
            ? `sent Sentry event ${sent.eventId}`
            : `::warning::the Sentry event was not sent: ${sent.problem}`,
        )
      : undefined,
    honeycombKey
      ? sendHoneycombEvent({
          key: honeycombKey,
          dataset: 'production-smoke',
          fields: smokeRunFields({
            ...run,
            attemptsUsed: Math.max(...results.map((result) => result.attemptsUsed)),
            secondsWaited,
          }),
          fetch,
        }).then((problem) =>
          problem === null
            ? 'sent Honeycomb event'
            : `::warning::the Honeycomb event was not sent: ${problem}`,
        )
      : undefined,
  ])
  for (const report of reports) {
    if (report !== undefined) {
      console.log(report)
    }
  }
  if (failures.length > 0) {
    process.exit(1)
  }
}
