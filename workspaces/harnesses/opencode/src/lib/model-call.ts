// A model call of the harness gets the caps of a model call of the tool loop in
// revision.city (src/reviews/lib/openrouter.ts).

// The options of one model call, as OpenCode gives them to the `context` hook.
// OpenCode sends a key that is not a generation option to the provider
// unchanged.
export interface ModelCallOptions {
  maxTokens?: number
  [key: string]: unknown
}

// A findings answer is a few thousand tokens, and the reasoning tokens also
// count. Without this cap, OpenCode asked for 256,000 tokens, and two asks
// passed their 5 minute limit with one long model call (2026-12-13).
export const MAX_OUTPUT_TOKENS = 32_000

// Without a reasoning budget, a reasoning model can use the whole cap to reason
// and give no answer. DeepSeek recommends temperature 1 and top_p 0.95 for its
// V4 models: at a lower temperature, the reasoning can repeat until the cap.
const SAMPLING = {reasoning: {effort: 'medium'}, temperature: 1, topP: 0.95}

export const capModelCall = (options: ModelCallOptions): ModelCallOptions => ({
  ...options,
  ...SAMPLING,
  maxTokens: Math.min(options.maxTokens ?? MAX_OUTPUT_TOKENS, MAX_OUTPUT_TOKENS),
})

export const CUT_REPLY_REASON = `The model reply reached the cap of ${MAX_OUTPUT_TOKENS} output tokens.`

// The caller sends the only user message. After a reply that the cap cut,
// OpenCode adds a user message that asks the model to go on, up to two times.
export function continuesCutReply(messages: readonly {role: string}[]): boolean {
  const firstReply = messages.findIndex(({role}) => role === 'assistant')
  return firstReply !== -1 && messages.slice(firstReply).some(({role}) => role === 'user')
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

// OpenCode sets a tool choice only at its step limit, and the OpenRouter body
// drops a `tool_choice` option of the `context` hook. So the tool choice goes
// into the request body, and a tool choice of OpenCode stays.
export async function requireToolCall(request: Request): Promise<Request> {
  const body: unknown = await request
    .clone()
    .json()
    .catch(() => undefined)
  if (
    !isRecord(body) ||
    !Array.isArray(body.tools) ||
    body.tools.length === 0 ||
    body.tool_choice !== undefined
  ) {
    return request
  }
  const headers = new Headers(request.headers)
  headers.delete('content-length')
  return new Request(request, {
    method: request.method,
    headers,
    body: JSON.stringify({...body, tool_choice: 'required'}),
  })
}
