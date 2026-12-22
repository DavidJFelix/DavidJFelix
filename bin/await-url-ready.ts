#!/usr/bin/env bun
// Readiness gate for new preview uploads on *.workers.dev. The Cloudflare API
// accepts an upload before every Cloudflare machine serves it. Until then, two
// things can go wrong:
//
// - A new hostname answers 404, also after an early 200.
// - A hostname that an earlier upload used still serves that upload. It answers
//   200, but a page of one upload can name a file that the other does not have.
//
// Three rules shape this gate:
//
// 1. Ready means N good rounds in a row, spaced in time. A failure after a good
//    round starts the count again.
// 2. Probe exactly the URLs that the later checks fetch. Cloudflare can cache a
//    404 for one full URL while the others serve (PR #341), so a probe adds no
//    query string.
// 3. Each round asks many times which upload answers, on a new connection each
//    time, because the old and the new upload can serve side by side. The id
//    comes from bin/upload-preview.ts. Without READY_UPLOAD_ID the gate skips
//    this check (f311x deploys through alchemy and has no id).
//
// Usage: READY_URL=https://pr-1-app.acct.workers.dev READY_ROUTES=/,/chat \
//        READY_UPLOAD_ID=<id> bun bin/await-url-ready.ts

import {type SmokeFetch, fetchSameOrigin} from '@davidjfelix/smoke'
import {accessHeaders} from './cloudflare-access'
import {UPLOAD_ID_FILE} from './upload-preview'

// A few requests of 100 can get the previous upload for almost a minute after
// the new one (measured in PR #1440), so a small sample misses it.
const UPLOAD_ID_REQUESTS = 50

export interface Probe {
  ok: boolean
  detail: string
}

export interface AwaitReadyOptions {
  url: string
  routes: Array<string>
  deadlineMs: number
  consecutive: number
  intervalMs: number
  probe: (url: string) => Promise<Probe>
  probeUpload?: () => Promise<Probe>
  sleep: (ms: number) => Promise<unknown>
  log: (line: string) => void
}

export interface AwaitReadyResult {
  ready: boolean
  rounds: number
  elapsedMs: number
  lastDetail: string
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`
}

// The connection affects which upload answers (measured in PR #1440), so one
// reused connection is a poor sample.
const fetchOnNewConnection: SmokeFetch = (url, init) => fetch(url, {...init, keepalive: false})

/**
 * One readiness probe: does the URL currently serve a successful response?
 * The same request as bin/smoke-url.ts, so the gate sees the same (possibly
 * cached) response it will. Status-only on purpose: content correctness is
 * the smoke test's job. The request carries the Cloudflare Access
 * service-token headers, so it follows redirects only on the same origin. A
 * redirect to another origin, the Access login page included, counts as not
 * ready.
 */
export async function probeUrl(
  url: string,
  fetchImpl: SmokeFetch = fetchOnNewConnection,
): Promise<Probe> {
  try {
    const fetched = await fetchSameOrigin({
      url: new URL(url),
      fetch: fetchImpl,
      headers: accessHeaders(process.env),
    })
    if ('problem' in fetched) {
      return {ok: false, detail: fetched.problem}
    }
    await fetched.response.body?.cancel()
    return {ok: fetched.response.ok, detail: `HTTP ${fetched.response.status}`}
  } catch (err) {
    return {ok: false, detail: err instanceof Error ? err.message : String(err)}
  }
}

export interface ProbeUploadIdParams {
  base: string
  uploadId: string
  requests: number
  fetch?: SmokeFetch
}

export async function probeUploadId({
  base,
  uploadId,
  requests,
  fetch: fetchImpl = fetchOnNewConnection,
}: ProbeUploadIdParams): Promise<Probe> {
  const url = new URL(UPLOAD_ID_FILE, base)
  const servesUpload = async (): Promise<boolean> => {
    try {
      const fetched = await fetchSameOrigin({
        url,
        fetch: fetchImpl,
        headers: accessHeaders(process.env),
      })
      return 'response' in fetched && (await fetched.response.text()) === uploadId
    } catch {
      return false
    }
  }
  const answers = await Promise.all(Array.from({length: requests}, servesUpload))
  const missed = answers.filter((isThisUpload) => !isThisUpload).length
  return {ok: missed === 0, detail: `${missed} of ${requests} requests missed this upload`}
}

// A failure after a good round starts the count again, because one good round
// does not prove that every Cloudflare machine serves the upload.
export async function awaitReady(options: AwaitReadyOptions): Promise<AwaitReadyResult> {
  const {url, routes, deadlineMs, consecutive, intervalMs, probe, probeUpload, sleep, log} = options
  const start = Date.now()
  // Each round runs after the last one, and its streak builds on the last one's.
  const runRound = async ({streak, rounds, lastDetail}: RoundState): Promise<AwaitReadyResult> => {
    if (Date.now() - start >= deadlineMs) {
      return {ready: false, rounds, elapsedMs: Date.now() - start, lastDetail}
    }
    const results = await Promise.all([
      ...routes.map(async (route) => ({
        route,
        ...(await probe(new URL(route, url).toString())),
      })),
      ...(probeUpload ? [probeUpload().then((result) => ({route: 'upload id', ...result}))] : []),
    ])
    const round = rounds + 1
    const failures = results.filter((result) => !result.ok)
    const detail =
      failures.length === 0
        ? `all ${routes.length} route(s) OK`
        : failures.map((failure) => `${failure.route} -> ${failure.detail}`).join('; ')
    if (failures.length === 0) {
      if (streak === 0 && round > 1) {
        log(`first all-OK round after ${seconds(Date.now() - start)}`)
      }
      if (streak + 1 >= consecutive) {
        return {ready: true, rounds: round, elapsedMs: Date.now() - start, lastDetail: detail}
      }
      await sleep(intervalMs)
      return runRound({streak: streak + 1, rounds: round, lastDetail: detail})
    }
    if (streak > 0) {
      log(
        `readiness flapped after ${streak} all-OK round(s): ${detail} at ` +
          `${seconds(Date.now() - start)} — restarting the streak`,
      )
    } else if (detail !== lastDetail) {
      log(`not ready (${detail}) at ${seconds(Date.now() - start)}`)
    }
    await sleep(intervalMs)
    return runRound({streak: 0, rounds: round, lastDetail: detail})
  }
  return runRound({streak: 0, rounds: 0, lastDetail: 'never probed'})
}

interface RoundState {
  streak: number
  rounds: number
  lastDetail: string
}

if (import.meta.main) {
  await main()
}

async function main(): Promise<void> {
  const url = process.env.READY_URL
  if (!url) {
    console.error('::error::READY_URL must be set to the deployed URL to await')
    process.exit(1)
  }
  const routes = (process.env.READY_ROUTES ?? '/').split(',')
  const deadlineMs = Number(process.env.READY_DEADLINE_MS ?? 180_000)
  const consecutive = Number(process.env.READY_CONSECUTIVE ?? 4)
  const intervalMs = Number(process.env.READY_INTERVAL_MS ?? 3_000)
  const uploadId = process.env.READY_UPLOAD_ID

  console.log(
    `awaiting ${consecutive} consecutive all-OK rounds for ${routes.join(', ')} at ${url} ` +
      `(probing every ${seconds(intervalMs)}, deadline ${seconds(deadlineMs)})`,
  )
  const result = await awaitReady({
    url,
    routes,
    deadlineMs,
    consecutive,
    intervalMs,
    probe: probeUrl,
    probeUpload: uploadId
      ? () => probeUploadId({base: url, uploadId, requests: UPLOAD_ID_REQUESTS})
      : undefined,
    sleep: Bun.sleep,
    log: console.log,
  })
  if (!result.ready) {
    console.error(
      `::error::${url} still not ready after ${seconds(result.elapsedMs)} ` +
        `(${result.rounds} rounds; last result: ${result.lastDetail}). A fresh ` +
        'workers.dev hostname that never converges usually means the deploy did ' +
        'not actually enable workers.dev for the worker, or Cloudflare routing ' +
        'is degraded. Requests that miss this upload mean that the hostname ' +
        'still serves an earlier one.',
    )
    process.exit(1)
  }
  console.log(
    `ready: ${routes.length} route(s) sustained for ${consecutive} consecutive rounds, ` +
      `converged after ${seconds(result.elapsedMs)} (${result.rounds} rounds)`,
  )
}
