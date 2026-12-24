// Pre-merge smoke gate: starts the proxy as the image does and checks its start, two answers that
// need no GitHub, and its stop. The runner of @davidjfelix/smoke needs a page at `/`, and this
// service has none.

const PORT = '4392'
const base = `http://127.0.0.1:${PORT}`

const server = Bun.spawn([process.execPath, 'src/main.ts', PORT], {
  stdout: 'pipe',
  stderr: 'inherit',
  timeout: 20_000,
})
const output = server.stdout.pipeThrough(new TextDecoderStream()).getReader()

const started = await output.read()
const health = await fetch(`${base}/healthz`)
const unknown = await fetch(base)
server.kill('SIGTERM')
const stopped = await output.read()
const exitCode = await server.exited

const problems = [
  started.value === '{"event":"start"}\n' ? null : `start line: ${started.value}`,
  health.status === 200 ? null : `GET /healthz: HTTP ${health.status}`,
  unknown.status === 404 && unknown.headers.get('x-login-egress') === 'error'
    ? null
    : `GET /: HTTP ${unknown.status}`,
  stopped.value === '{"event":"shutdown"}\n' ? null : `shutdown line: ${stopped.value}`,
  exitCode === 0 ? null : `exit code ${exitCode}`,
].filter((problem) => problem !== null)

for (const problem of problems) {
  console.error(`::error::smoke test failed -- ${problem}`)
}
if (problems.length > 0) {
  process.exit(1)
}
console.log('OK: the proxy starts, answers, and stops')
