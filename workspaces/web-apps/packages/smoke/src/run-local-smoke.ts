import {spawn} from 'node:child_process'
import {existsSync} from 'node:fs'
import {setTimeout as sleep} from 'node:timers/promises'
import {checkRoute} from './check-route'

/** The command that serves a production build, and the variables it adds to the environment. */
export interface Boot {
  /**
   * Starts with the server binary (`node_modules/.bin/...`), not `bun run`: a kill does not reach a
   * server under a wrapper, and the server then holds the port after the run.
   */
  readonly command: readonly [string, ...string[]]
  readonly env?: Readonly<Record<string, string>>
}

/** Boots the build with `vite preview`; the Cloudflare Vite plugin runs the built worker. */
export const vitePreview = (port: number): Boot => ({
  command: ['node_modules/.bin/vite', 'preview', '--host', '127.0.0.1', '--port', String(port)],
})

/** Boots the build with `astro preview`; `--ignore-lock` keeps it attached under an agent. */
export const astroPreview = (port: number): Boot => ({
  command: [
    'node_modules/.bin/astro',
    'preview',
    '--host',
    '127.0.0.1',
    '--port',
    String(port),
    '--ignore-lock',
  ],
})

export interface WranglerDevParams {
  readonly port: number
  /** Arguments before the port, for example the worker entry when no wrangler.toml names it. */
  readonly args?: readonly string[]
}

/**
 * Boots the built worker with `wrangler dev`, for an app that the Cloudflare Vite plugin does not
 * build. Run wrangler itself, not a framework preview that wraps it: a kill does not reach it then.
 */
export const wranglerDev = ({port, args = []}: WranglerDevParams): Boot => ({
  command: [
    'node_modules/.bin/wrangler',
    'dev',
    ...args,
    '--port',
    String(port),
    '--ip',
    '127.0.0.1',
  ],
  env: {WRANGLER_SEND_METRICS: 'false'},
})

/** An extra check that runs with the routes, for example of a backend route. */
export interface SmokeCheck {
  /** Printed after `OK:` when the check passes. */
  readonly name: string
  /** Returns the problem, or null when the check passes. */
  readonly run: (base: string) => Promise<string | null>
}

/** The settings of the local smoke check of one app. */
export interface LocalSmokeOptions {
  /** Gives the server command for a port. */
  readonly boot: (port: number) => Boot
  /** The port when `SMOKE_PORT` is not set. Each app has its own port. */
  readonly port: number
  /** The routes when `SMOKE_ROUTES` (comma-separated) is not set. */
  readonly routes: readonly string[]
  /** A file that the build writes. The run stops before the boot when the file is missing. */
  readonly buildOutput: string
  /** Require `immutable` in the Cache-Control of each client asset. */
  readonly immutableAssets?: boolean
  readonly checks?: readonly SmokeCheck[]
  /** The time that the server has to serve its first page. Default 60 seconds. */
  readonly readyTimeoutMs?: number
  /** Gives `SMOKE_PORT`, `SMOKE_ROUTES` and the server environment. Default `process.env`. */
  readonly env?: Readonly<Record<string, string | undefined>>
}

const READY_POLL_MS = 500
const STOP_TIMEOUT_MS = 3_000
const SERVER_OUTPUT_TAIL_CHARS = 20_000

/**
 * Starts the server of an app's production build, which must exist, and runs `checkRoute` on each
 * route and each extra check, all at the same time. Stops the server, also after a failure. Prints
 * a line for each pass, a GitHub `::error::` line for each problem, and the end of the server
 * output after a failure.
 *
 * @returns the exit code: 0 when every check passes, else 1
 */
export async function runLocalSmoke({
  boot,
  port,
  routes,
  buildOutput,
  immutableAssets = false,
  checks = [],
  readyTimeoutMs = 60_000,
  env = process.env,
}: LocalSmokeOptions): Promise<number> {
  if (!existsSync(buildOutput)) {
    console.error(`::error::${buildOutput} is missing -- run \`mise run build\` first`)
    return 1
  }
  const smokePort = Number(env.SMOKE_PORT ?? port)
  const smokeRoutes = env.SMOKE_ROUTES?.split(',') ?? routes
  const base = `http://127.0.0.1:${smokePort}`
  const server = startServer(boot(smokePort), env)
  const problems = await checkServer({
    base,
    server,
    routes: smokeRoutes,
    immutableAssets,
    checks,
    readyTimeoutMs,
  }).finally(() => stopServer(server))

  for (const problem of problems) {
    console.error(`::error::smoke test failed — ${problem}`)
  }
  if (problems.length === 0) {
    return 0
  }
  // cSpell:words endgroup -- a GitHub Actions workflow command
  console.error(`::group::server output\n${server.output()}\n::endgroup::`)
  return 1
}

interface Server {
  readonly stop: () => void
  readonly kill: () => void
  readonly exited: Promise<string>
  readonly isRunning: () => boolean
  readonly output: () => string
}

function startServer(boot: Boot, env: Readonly<Record<string, string | undefined>>): Server {
  const [command, ...args] = boot.command
  const child = spawn(command, args, {
    env: {...env, ...boot.env, CI: 'true'},
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  const keep = (chunk: Buffer) => {
    output = (output + chunk.toString()).slice(-SERVER_OUTPUT_TAIL_CHARS)
  }
  child.stdout.on('data', keep)
  child.stderr.on('data', keep)
  let running = true
  const exited = new Promise<string>((resolve) => {
    child.once('error', (error) => resolve(error.message))
    child.once('exit', (code, signal) => resolve(`exit code ${code ?? signal}`))
  }).then((how) => {
    running = false
    return how
  })
  return {
    stop: () => child.kill('SIGTERM'),
    kill: () => child.kill('SIGKILL'),
    exited,
    isRunning: () => running,
    output: () => output,
  }
}

async function stopServer(server: Server): Promise<void> {
  if (!server.isRunning()) {
    return
  }
  server.stop()
  await Promise.race([server.exited, sleep(STOP_TIMEOUT_MS)])
  if (server.isRunning()) {
    server.kill()
    await server.exited
  }
}

interface CheckServerParams {
  readonly base: string
  readonly server: Server
  readonly routes: readonly string[]
  readonly immutableAssets: boolean
  readonly checks: readonly SmokeCheck[]
  readonly readyTimeoutMs: number
}

async function checkServer({
  base,
  server,
  routes,
  immutableAssets,
  checks,
  readyTimeoutMs,
}: CheckServerParams): Promise<readonly string[]> {
  const notReady = await waitForReady({base, server, deadline: Date.now() + readyTimeoutMs})
  if (notReady !== null) {
    return [notReady]
  }
  const results = await Promise.all([
    ...routes.map((route) =>
      settle({
        name: route,
        pass: `${route} serves a working bundle`,
        run: () => checkRoute({base, route, fetch, immutableAssets}),
      }),
    ),
    ...checks.map((check) => settle({...check, pass: check.name, run: () => check.run(base)})),
  ])
  for (const {pass} of results.filter(({problem}) => problem === null)) {
    console.log(`OK: ${pass}`)
  }
  return results.map(({problem}) => problem).filter((problem) => problem !== null)
}

interface SettleParams {
  readonly name: string
  readonly pass: string
  readonly run: () => Promise<string | null>
}

async function settle({name, pass, run}: SettleParams) {
  const problem = await run().catch(
    (error: unknown) => `${name} -> ${error instanceof Error ? error.message : String(error)}`,
  )
  return {pass, problem}
}

interface WaitForReadyParams {
  readonly base: string
  readonly server: Server
  readonly deadline: number
}

async function waitForReady({base, server, deadline}: WaitForReadyParams): Promise<string | null> {
  if (!server.isRunning()) {
    return `the server stopped before it served ${base} (${await server.exited})`
  }
  // A try at the time limit still gets one poll interval, so the last interval is checked too.
  const tryMs = Math.max(deadline - Date.now(), READY_POLL_MS)
  const answer = await fetch(base, {signal: AbortSignal.timeout(tryMs)}).catch(() => null)
  await answer?.body?.cancel()
  if (answer?.ok) {
    return null
  }
  const remainingMs = deadline - Date.now()
  if (remainingMs <= 0) {
    return `the server did not serve ${base} before the time limit`
  }
  await sleep(Math.min(READY_POLL_MS, remainingMs))
  return waitForReady({base, server, deadline})
}
