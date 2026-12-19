// Shared smoke checks for f311x, used by both gates:
//   - bin/smoke-test.ts  -- post-deploy, against prod URLs
//   - bin/smoke-local.ts -- pre-merge, the chat check against a local wrangler-dev boot
//
// A URL passes when its page holds the shared contract of @davidjfelix/smoke (no dev virtual entry,
// the 2026-06-11 incident, and every client asset serves) and the chat endpoint echoes a message
// back, so a hydrated shell with a dead backend fails too.

import {checkRoute} from '@davidjfelix/smoke'

export async function checkUrl(url: string): Promise<string | null> {
  const {origin, pathname} = new URL(url)
  return (await checkRoute({base: origin, route: pathname, fetch})) ?? checkChat(url)
}

// The chat loop is the whole point of the app: a hydrated shell talking to a
// dead backend is still broken. POST an AG-UI RunAgentInput and require the echo
// stream back -- lifecycle events plus the message echoed verbatim -- so a
// backend regression fails the gate, not just a broken client bundle.
export async function checkChat(url: string): Promise<string | null> {
  const sentinel = `smoke-${Math.random().toString(36).slice(2, 8)}`
  const res = await fetch(new URL('agents/chat-agent/default', url), {
    method: 'POST',
    headers: {'content-type': 'application/json', accept: 'text/event-stream'},
    body: JSON.stringify({messages: [{role: 'user', content: sentinel}]}),
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) {
    return `chat endpoint -> HTTP ${res.status}`
  }
  const body = await res.text()
  for (const marker of ['RUN_STARTED', 'TEXT_MESSAGE_CONTENT', 'RUN_FINISHED']) {
    if (!body.includes(marker)) {
      return `chat stream missing ${marker}`
    }
  }
  if (!body.includes(sentinel)) {
    return 'chat stream did not echo the message back'
  }
  return null
}

// Check each URL, giving each a few attempts to ride out propagation. Returns
// one `${url}: ${problem}` string per URL that never passed.
export async function runSmoke(
  urls: string[],
  {attempts, retryDelayMs}: {attempts: number; retryDelayMs: number},
): Promise<Array<string>> {
  const failures: Array<string> = []
  for (const url of urls) {
    let lastProblem = 'unreachable'
    let passed = false
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        const problem = await checkUrl(url)
        if (problem === null) {
          console.log(`OK: ${url} serves a production bundle`)
          passed = true
          break
        }
        lastProblem = problem
      } catch (err) {
        lastProblem = err instanceof Error ? err.message : String(err)
      }
      if (attempt < attempts) {
        await Bun.sleep(retryDelayMs)
      }
    }
    if (!passed) {
      failures.push(`${url}: ${lastProblem}`)
    }
  }
  return failures
}
