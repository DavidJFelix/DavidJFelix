import {createServer} from 'node:net'
import {expect, test, vi} from 'vitest'
import {
  astroPreview,
  type Boot,
  type LocalSmokeOptions,
  runLocalSmoke,
  vitePreview,
  wranglerDev,
} from './run-local-smoke'

const WORKING_PAGE = '<html><script src="/app.js"></script></html>'
// A test server in plain Node: it serves PAGE after PAGE_DELAY_MS at every path but /app.js.
const SERVER = `
  const page = process.env.PAGE
  const pageDelayMs = Number(process.env.PAGE_DELAY_MS)
  require('node:http')
    .createServer((request, response) => {
      const isAsset = request.url === '/app.js'
      response.setHeader('content-type', isAsset ? 'text/javascript' : 'text/html')
      setTimeout(() => response.end(isAsset ? '' : page), isAsset ? 0 : pageDelayMs)
    })
    .listen(Number(process.argv[1]), '127.0.0.1', () => console.log('test server ready'))
`

const nodeServer =
  (page: string, pageDelayMs = 0): ((port: number) => Boot) =>
  (port) => ({
    command: [process.execPath, '-e', SERVER, String(port)],
    env: {PAGE: page, PAGE_DELAY_MS: String(pageDelayMs)},
  })

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const address = probe.address()
      probe.close(() => resolve(typeof address === 'object' && address ? address.port : 0))
    })
  })

const isServing = (port: number) =>
  fetch(`http://127.0.0.1:${port}/`).then(
    () => true,
    () => false,
  )

// Collects the printed lines instead of writing them to the test output.
function captureOutput() {
  const passes = vi.spyOn(console, 'log').mockImplementation(() => undefined)
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  return {
    passes: () => passes.mock.calls.map(([line]) => String(line)),
    errors: () => errors.mock.calls.map(([line]) => String(line)),
  }
}

async function smokeOptions(
  overrides: Partial<LocalSmokeOptions> = {},
): Promise<LocalSmokeOptions> {
  return {
    boot: nodeServer(WORKING_PAGE),
    port: await freePort(),
    routes: ['/'],
    buildOutput: import.meta.filename,
    readyTimeoutMs: 10_000,
    env: {},
    ...overrides,
  }
}

test('a run passes when every route and check passes, and stops the server', async () => {
  const output = captureOutput()
  const options = await smokeOptions({
    routes: ['/', '/about'],
    checks: [{name: 'the backend answers', run: async () => null}],
  })

  expect(await runLocalSmoke(options)).toBe(0)
  expect(output.passes()).toEqual([
    'OK: / serves a working bundle',
    'OK: /about serves a working bundle',
    'OK: the backend answers',
  ])
  expect(await isServing(options.port)).toBe(false)
})

test('a failed route fails the run, stops the server, and prints its output', async () => {
  const output = captureOutput()
  const options = await smokeOptions({boot: nodeServer('<html>no assets</html>')})

  expect(await runLocalSmoke(options)).toBe(1)
  expect(output.errors()).toEqual([
    '::error::smoke test failed — / -> names no client asset (.js or .css)',
    expect.stringContaining('test server ready'),
  ])
  expect(await isServing(options.port)).toBe(false)
})

test('a check that throws fails the run and stops the server', async () => {
  const output = captureOutput()
  const options = await smokeOptions({
    checks: [
      {
        name: '/api/chat',
        run: async () => {
          throw new Error('socket hang up')
        },
      },
      {name: 'the queue', run: async () => Promise.reject('closed')},
    ],
  })

  expect(await runLocalSmoke(options)).toBe(1)
  expect(output.errors().slice(0, 2)).toEqual([
    '::error::smoke test failed — /api/chat -> socket hang up',
    '::error::smoke test failed — the queue -> closed',
  ])
  expect(await isServing(options.port)).toBe(false)
})

test('a server that answers after more than 2 seconds is ready within the time limit', async () => {
  const output = captureOutput()
  const options = await smokeOptions({boot: nodeServer(WORKING_PAGE, 2_100), readyTimeoutMs: 4_000})

  expect(await runLocalSmoke(options)).toBe(0)
  expect(output.passes()).toEqual(['OK: / serves a working bundle'])
}, 10_000)

// The first try comes before Node listens, so only a try in the last poll interval can pass.
test('a server that starts to serve in the last poll interval is ready', async () => {
  const output = captureOutput()
  const options = await smokeOptions({readyTimeoutMs: 300})

  expect(await runLocalSmoke(options)).toBe(0)
  expect(output.passes()).toEqual(['OK: / serves a working bundle'])
})

test('SMOKE_PORT and SMOKE_ROUTES replace the port and the routes', async () => {
  const output = captureOutput()
  const port = await freePort()

  const exitCode = await runLocalSmoke(
    await smokeOptions({env: {SMOKE_PORT: String(port), SMOKE_ROUTES: '/one,/two'}}),
  )

  expect(exitCode).toBe(0)
  expect(output.passes()).toEqual([
    'OK: /one serves a working bundle',
    'OK: /two serves a working bundle',
  ])
})

test('a run fails before the boot when the build output is missing', async () => {
  const output = captureOutput()
  const boot = vi.fn<(port: number) => Boot>(nodeServer(WORKING_PAGE))

  const exitCode = await runLocalSmoke(await smokeOptions({boot, buildOutput: 'no/such/file'}))

  expect(exitCode).toBe(1)
  expect(boot).not.toHaveBeenCalled()
  expect(output.errors()).toEqual([
    '::error::no/such/file is missing -- run `mise run build` first',
  ])
})

test.each([
  {
    name: 'exits',
    command: [process.execPath, '-e', 'process.exit(3)'],
    problem: 'exit code 3',
  },
  {
    name: 'cannot start',
    command: ['/no/such/server'],
    problem: 'ENOENT',
  },
])('a run fails at once when the server $name before it serves', async ({command, problem}) => {
  const output = captureOutput()
  const options = await smokeOptions({
    boot: () => ({command: [command[0] ?? '', ...command.slice(1)]}),
    readyTimeoutMs: 60_000,
  })

  expect(await runLocalSmoke(options)).toBe(1)
  expect(output.errors()[0]).toMatch(
    new RegExp(`the server stopped before it served http://127.0.0.1:\\d+ \\(.*${problem}`),
  )
})

// Answers 503 at every path and ignores SIGTERM, so only SIGKILL stops it.
const UNREADY_SERVER = `
  process.on('SIGTERM', () => undefined)
  require('node:http')
    .createServer((request, response) => {
      response.statusCode = 503
      response.end()
    })
    .listen(Number(process.argv[1]), '127.0.0.1')
`

test('a server that never serves fails the run at the time limit and is killed', async () => {
  const output = captureOutput()
  const options = await smokeOptions({
    boot: (port) => ({command: [process.execPath, '-e', UNREADY_SERVER, String(port)]}),
    readyTimeoutMs: 500,
  })

  expect(await runLocalSmoke(options)).toBe(1)
  expect(output.errors()[0]).toMatch(/the server did not serve .* before the time limit$/)
  expect(await isServing(options.port)).toBe(false)
}, 10_000)

test.each([
  {
    name: 'vitePreview',
    boot: vitePreview(4389),
    command: ['node_modules/.bin/vite', 'preview', '--host', '127.0.0.1', '--port', '4389'],
  },
  {
    name: 'astroPreview',
    boot: astroPreview(4381),
    command: [
      'node_modules/.bin/astro',
      'preview',
      '--host',
      '127.0.0.1',
      '--port',
      '4381',
      '--ignore-lock',
    ],
  },
  {
    name: 'wranglerDev',
    boot: wranglerDev({port: 4387}),
    command: ['node_modules/.bin/wrangler', 'dev', '--port', '4387', '--ip', '127.0.0.1'],
  },
  {
    name: 'wranglerDev with a worker entry',
    boot: wranglerDev({port: 4383, args: ['dist/server/server.js']}),
    command: [
      'node_modules/.bin/wrangler',
      'dev',
      'dist/server/server.js',
      '--port',
      '4383',
      '--ip',
      '127.0.0.1',
    ],
  },
])('$name serves the build on the port, on the loopback address only', ({boot, command}) => {
  expect(boot.command).toEqual(command)
})

test('wranglerDev sends no metrics', () => {
  expect(wranglerDev({port: 4387}).env).toEqual({WRANGLER_SEND_METRICS: 'false'})
})
