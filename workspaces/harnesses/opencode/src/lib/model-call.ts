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

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

export const answerCallOptions = (options: ModelCallOptions): ModelCallOptions => ({
  ...capModelCall(options),
  reasoning: {effort: 'none'},
})

// The parts of a message in the `context` hook that the cut checks read.
export interface HookMessage {
  role: string
  content?: readonly HookPart[]
}

interface HookPart {
  type?: unknown
  name?: unknown
  result?: {type?: unknown; value?: unknown}
}

// OpenCode 2.5.1 gives this error to a tool call that the length limit cut, and
// then goes on without a user message.
const CUT_TOOL_INPUT = 'tool.input-incomplete'
const LENGTH_STOP = '(stop reason: length)'

function isCutCall({type, name, result}: HookPart, tool: string): boolean {
  const error = result?.type === 'error' && isRecord(result.value) ? result.value.error : undefined
  return (
    type === 'tool-result' &&
    name === tool &&
    isRecord(error) &&
    error.type === CUT_TOOL_INPUT &&
    typeof error.message === 'string' &&
    error.message.includes(LENGTH_STOP)
  )
}

// After a reply that the length limit cut, OpenCode adds a user message that
// asks the model to go on. As in the tool loop, of the cut tool calls only a
// call of `answerTool` counts.
export function latestReplyCut(messages: readonly HookMessage[], answerTool?: string): boolean {
  const lastReply = messages.findLastIndex(({role}) => role === 'assistant')
  return (
    lastReply !== -1 &&
    messages
      .slice(lastReply + 1)
      .some(
        ({role, content = []}) =>
          role === 'user' ||
          (answerTool !== undefined && content.some((part) => isCutCall(part, answerTool))),
      )
  )
}

// The note takes the place of the user message in which OpenCode asks the model
// to go on. After a cut tool call, OpenCode sends no such message.
export function withAnswerNote(messages: readonly HookMessage[], note: string): HookMessage[] {
  const message = {role: 'user', content: [{type: 'text', text: note}]}
  return messages.at(-1)?.role === 'user'
    ? [...messages.slice(0, -1), message]
    : [...messages, message]
}

// OpenCode sets a tool choice only at its step limit, and the OpenRouter body
// drops a `tool_choice` option of the `context` hook. So the tool choice goes
// into the request body, and a tool choice of OpenCode stays.
export async function requireToolCall(request: Request): Promise<Request> {
  const body = await bodyOf(request)
  if (
    !isRecord(body) ||
    !Array.isArray(body.tools) ||
    body.tools.length === 0 ||
    body.tool_choice !== undefined
  ) {
    return request
  }
  return withBody(request, {...body, tool_choice: 'required'})
}

export type JsonSchema = Readonly<Record<string, unknown>>

// OpenCode checks the arguments of a tool call against the schema that it
// sends, and refuses a call that does not match. So OpenCode keeps the open
// schema, and only the request body shows the model the other schema.
export async function withModelParameters(
  request: Request,
  modelParameters: ReadonlyMap<string, JsonSchema>,
): Promise<Request> {
  if (modelParameters.size === 0) {
    return request
  }
  const body = await bodyOf(request)
  if (!isRecord(body) || !Array.isArray(body.tools)) {
    return request
  }
  const tools = body.tools.map((tool: unknown) => {
    if (!isRecord(tool) || !isRecord(tool.function)) {
      return tool
    }
    const parameters = modelParameters.get(String(tool.function.name))
    return parameters === undefined ? tool : {...tool, function: {...tool.function, parameters}}
  })
  return withBody(request, {...body, tools})
}

const bodyOf = (request: Request): Promise<unknown> =>
  request
    .clone()
    .json()
    .catch(() => undefined)

function withBody(request: Request, body: Record<string, unknown>): Request {
  const headers = new Headers(request.headers)
  headers.delete('content-length')
  return new Request(request, {method: request.method, headers, body: JSON.stringify(body)})
}
