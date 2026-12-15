/// <reference types="bun" />
// Pre-merge smoke gate: boots the production preview server and checks the
// critical path serves a working bundle -- each route returns 200, the response
// is a complete HTML document, and any hashed client asset it references itself
// serves. Catches the "deployed but broken" class (route 404/500, missing
// assets) before merge. Deterministic and secret-free. It also checks that each
// worker route reaches the worker and does not get the SPA shell.
//
// Assumes `vite build` has run (the `smoke` mise task depends on `build`). The
// gate is parameterized (SMOKE_ROUTES / SMOKE_PORT) so the same checks can later
// target a per-PR preview deploy.

import {existsSync} from 'node:fs'

const PORT = Number(process.env.SMOKE_PORT ?? 4388)
const BASE_URL = `http://127.0.0.1:${PORT}`
const ROUTES = (process.env.SMOKE_ROUTES ?? '/').split(',')
const READY_TIMEOUT_MS = 60_000

// The worker serves these routes: the PostHog proxy, the Sentry tunnel, and the
// OG card. Each must reach the worker on a browser navigation and on a plain
// fetch from an SDK or a link scraper. If `runWorkerFirst` in
// cloudflare.config.ts does not name a route, the asset routing gives the SPA
// shell to a navigation. The /diag request goes to the PostHog asset host. The
// check rejects only the shell, so an upstream error also passes.
const WORKER_ROUTES = ['/diag/static/array.js', '/bugs', '/og/default.png']
const WORKER_REQUESTS: Record<string, HeadersInit> = {
  navigation: {'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document', Accept: 'text/html'},
  fetch: {},
}

if (!existsSync('.cloudflare/output/v1/config.json')) {
  console.error('::error::.cloudflare/output is missing -- run `mise run build` first')
  process.exit(1)
}

// Boot the production build via `vite preview`. With @cloudflare/vite-plugin this
// serves the built worker (src/server.ts) and its assets in workerd, with the
// asset routing of cloudflare.config.ts. Spawn the vite binary directly (not
// through `bun run`): killing the bun wrapper does not cascade to the server, so
// it would outlive teardown and hold the port.
const server = Bun.spawn(
  ['node_modules/.bin/vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT)],
  {env: {...process.env, CI: 'true'}, stdout: 'ignore', stderr: 'ignore'},
)

async function check(route: string): Promise<string | null> {
  const page = await fetch(new URL(route, BASE_URL), {signal: AbortSignal.timeout(15_000)})
  if (!page.ok) {
    return `${route} -> HTTP ${page.status}`
  }
  const html = await page.text()
  if (!/<\/html>/i.test(html)) {
    return `${route} -> response is not a complete HTML document`
  }
  const asset = html.match(/(?:src|href)="(\/[^"]+\.(?:js|css))"/)?.[1]
  if (asset) {
    const res = await fetch(new URL(asset, BASE_URL), {signal: AbortSignal.timeout(15_000)})
    if (!res.ok) {
      return `${route} asset ${asset} -> HTTP ${res.status}`
    }
  }
  return null
}

interface CheckWorkerRouteParams {
  route: string
  requestKind: string
  headers: HeadersInit
  shell: string
}

async function checkWorkerRoute({
  route,
  requestKind,
  headers,
  shell,
}: CheckWorkerRouteParams): Promise<string | null> {
  const res = await fetch(new URL(route, BASE_URL), {headers, signal: AbortSignal.timeout(15_000)})
  if ((await res.text()) === shell) {
    return `${route} (${requestKind}) -> the SPA shell, not the worker`
  }
  return null
}

async function waitForReady(): Promise<boolean> {
  const deadline = Date.now() + READY_TIMEOUT_MS
  while (Date.now() < deadline) {
    try {
      const res = await fetch(BASE_URL, {signal: AbortSignal.timeout(2_000)})
      if (res.ok) {
        return true
      }
    } catch {
      // not up yet -- keep polling
    }
    await Bun.sleep(500)
  }
  return false
}

let exitCode = 0
try {
  if (await waitForReady()) {
    for (const route of ROUTES) {
      const problem = await check(route)
      if (problem === null) {
        console.log(`OK: ${route} serves a working bundle`)
      } else {
        console.error(`::error::smoke test failed — ${problem}`)
        exitCode = 1
      }
    }
    const shell = await (await fetch(BASE_URL, {signal: AbortSignal.timeout(15_000)})).text()
    const workerChecks = WORKER_ROUTES.flatMap((route) =>
      Object.entries(WORKER_REQUESTS).map(([requestKind, headers]) => ({
        route,
        requestKind,
        headers,
        shell,
      })),
    )
    const workerResults = await Promise.all(
      workerChecks.map(async (params) => ({params, problem: await checkWorkerRoute(params)})),
    )
    for (const {
      params: {route, requestKind},
      problem,
    } of workerResults) {
      if (problem === null) {
        console.log(`OK: ${route} (${requestKind}) reaches the worker`)
      } else {
        console.error(`::error::smoke test failed — ${problem}`)
        exitCode = 1
      }
    }
  } else {
    console.error(
      `::error::preview did not become ready on ${BASE_URL} within ${READY_TIMEOUT_MS}ms`,
    )
    exitCode = 1
  }
} finally {
  server.kill()
  await Promise.race([server.exited, Bun.sleep(3_000)])
  server.kill('SIGKILL')
}

process.exit(exitCode)
