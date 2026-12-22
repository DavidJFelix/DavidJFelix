import type {Page} from '@playwright/test'
import * as z from 'zod'

// Shared by the Playwright specs (not a spec itself: importing one spec from
// another would register its tests twice). openApp lands on the shell once it
// is interactive; mockReply answers every chat request with a canned AG-UI
// stream, so the suite is deterministic and needs no OpenRouter key whether it
// runs against a local production boot or a preview deploy.

// Navigates and waits for React to hydrate (the root shell marks <body> once
// it has; see src/routes/__root.tsx). Before that the server-rendered
// composer takes keystrokes that no state sees, so a fill that lands early --
// routine against a deployed preview, where the bundle takes longer to
// arrive -- leaves the send button disabled for good.
export async function openApp(page: Page, path = '/') {
  await page.goto(path)
  await page.locator('body[data-hydrated]').waitFor()
}

function sse(events: ReadonlyArray<Record<string, unknown>>): string {
  return events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('')
}

const runIdsSchema = z.object({threadId: z.string().optional(), runId: z.string().optional()})

// Streams `text` the way the worker streams a reply: one assistant message in
// a few deltas, correlated to the run the client opened.
export async function mockReply(page: Page, text: string) {
  await page.route('**/api/chat', async (route) => {
    const {threadId, runId} = runIdsSchema.parse(route.request().postDataJSON())
    const ids = {threadId: threadId ?? 'thread', runId: runId ?? 'run'}
    await route.fulfill({
      status: 200,
      headers: {'content-type': 'text/event-stream'},
      body: sse([
        {type: 'RUN_STARTED', ...ids, timestamp: 1},
        {type: 'TEXT_MESSAGE_START', messageId: 'reply', role: 'assistant', timestamp: 2},
        ...text.split(/(?<=\s)/u).map((delta) => ({
          type: 'TEXT_MESSAGE_CONTENT',
          messageId: 'reply',
          delta,
          timestamp: 3,
        })),
        {type: 'TEXT_MESSAGE_END', messageId: 'reply', timestamp: 4},
        {type: 'RUN_FINISHED', ...ids, finishReason: 'stop', timestamp: 5},
      ]),
    })
  })
}
