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
  const problems = await Promise.all(
    urls.map(async (url) => {
      const problem = await checkWithRetries({url, attemptsLeft: attempts, retryDelayMs})
      if (problem === null) {
        console.log(`OK: ${url} serves a production bundle`)
        return []
      }
      return [`${url}: ${problem}`]
    }),
  )
  return problems.flat()
}

interface CheckWithRetriesParams {
  url: string
  attemptsLeft: number
  retryDelayMs: number
}

// Each attempt runs only after the last one failed and the delay passed.
async function checkWithRetries({
  url,
  attemptsLeft,
  retryDelayMs,
}: CheckWithRetriesParams): Promise<string | null> {
  if (attemptsLeft < 1) {
    return 'unreachable'
  }
  let problem: string | null
  try {
    problem = await checkUrl(url)
  } catch (err) {
    problem = err instanceof Error ? err.message : String(err)
  }
  if (problem === null || attemptsLeft === 1) {
    return problem
  }
  await Bun.sleep(retryDelayMs)
  return checkWithRetries({url, attemptsLeft: attemptsLeft - 1, retryDelayMs})
}
