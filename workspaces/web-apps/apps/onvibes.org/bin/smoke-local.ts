/// <reference types="bun" />
// Pre-merge smoke gate: boots the production build and checks each route with the shared contract
// of @davidjfelix/smoke, then the chat route. The Cloudflare Vite plugin makes `vite preview` serve
// the built worker in workerd, so `/` runs the real render path. The `smoke` task builds first.

import {runLocalSmoke, vitePreview} from '@davidjfelix/smoke/local'

// The chat route is the app's backend: a hydrated shell that talks to a dead route is still broken.
// No key is available here, so the check is the contract: a body outside it gets 400, and a valid
// one reaches the handler, which answers 503 with no key and 200 when .dev.vars has one.
async function checkChat(base: string): Promise<string | null> {
  const post = (body: unknown) =>
    fetch(new URL('/api/chat', base), {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    })
  const rejected = await post({messages: []})
  if (rejected.status !== 400) {
    return `/api/chat accepted an invalid body (HTTP ${rejected.status})`
  }
  const accepted = await post({messages: [{role: 'user', content: 'smoke'}]})
  // Never read a real reply to its end: the status is the check.
  await accepted.body?.cancel()
  if (accepted.status !== 200 && accepted.status !== 503) {
    return `/api/chat -> HTTP ${accepted.status}`
  }
  return null
}

process.exit(
  await runLocalSmoke({
    boot: vitePreview,
    port: 4386,
    routes: ['/'],
    buildOutput: '.cloudflare/output/v1/config.json',
    checks: [{name: '/api/chat holds its contract', run: checkChat}],
  }),
)
