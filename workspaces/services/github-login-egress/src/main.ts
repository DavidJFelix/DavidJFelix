import {type ExchangeEvent, handleRequest} from './proxy'

interface LifecycleEvent {
  readonly event: 'start' | 'shutdown'
}

function log(event: ExchangeEvent | LifecycleEvent): void {
  console.log(JSON.stringify(event))
}

const server = Bun.serve({
  // Only cloudflared needs to reach the proxy, and it runs in the same task.
  hostname: '127.0.0.1',
  port: process.argv[2] ?? 8080,
  development: false,
  fetch: (request) => handleRequest({request, fetch, log}),
})
log({event: 'start'})

// The process is PID 1 in the container, and Linux gives PID 1 no default action for SIGTERM.
process.once('SIGTERM', async () => {
  await server.stop()
  log({event: 'shutdown'})
  process.exit(0)
})
