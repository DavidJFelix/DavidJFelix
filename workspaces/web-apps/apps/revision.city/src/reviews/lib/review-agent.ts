import {z} from 'zod'
import type {AskModel, AskModelResult} from './ask-model'
import {type CompletionUsage, NO_USAGE, type ToolDefinition} from './openrouter'
import type {FileRead} from './repository-snapshot'
import {cutText, type ReviewToolCall, type ReviewTools, type ToolOutput} from './review-tools'
import {
  CUT_NOTE,
  MAX_TOOL_CALLS_PER_ROUND,
  MAX_TOOL_OUTPUT_CHARS,
  MAX_TOOL_ROUNDS,
} from './tool-loop'
import type {LogWideEvent, WideEventFields} from './wide-event'

// A request to the `ReviewAgent` Durable Object in the harness Worker
// (workspaces/harnesses/opencode). The model sees only `system` and `tools`.
export interface ReviewAgentRequest {
  prompt: string
  system: string
  // An OpenRouter model id. Without it, the harness uses its own default.
  model?: string
  tools?: readonly ToolDefinition[]
  // The harness calls this function through Workers RPC for each tool call. A
  // rejection ends the turn, so a tool puts its errors in `content`.
  runTool?: (call: ReviewToolCall) => Promise<{content: string}>
  // The most model calls for the request.
  maxSteps?: number
}

// The method of the `ReviewAgent` Durable Object that a review calls.
export interface ReviewAgent {
  ask: (request: ReviewAgentRequest) => Promise<unknown>
}

// The harness Worker has its own deploy, so its answer can change before this
// code does.
export const reviewAgentAnswerSchema = z.object({
  status: z.enum(['done', 'unanswered']),
  text: z.string().optional(),
  reason: z.string().optional(),
  model: z.string(),
  toolCalls: z.number(),
  inputTokens: z.number(),
  outputTokens: z.number(),
  reasoningTokens: z.number(),
  cachedInputTokens: z.number(),
  costUsd: z.number(),
})

type ReviewAgentAnswer = z.infer<typeof reviewAgentAnswerSchema>

export class ReviewAgentError extends Error {
  readonly temporary: boolean

  constructor(message: string, temporary: boolean) {
    super(message)
    this.temporary = temporary
  }
}

// The Workflow stops a review step after 15 minutes, and a chunk review asks
// twice: once for the review, then once for the checks of its findings.
export const REVIEW_AGENT_TIMEOUT_MS = 5 * 60_000

// OpenCode makes its last step an answer without tools, as the last round of
// the tool loop does.
const MAX_STEPS = MAX_TOOL_ROUNDS + 1

const MAX_TOOL_CALLS = MAX_TOOL_ROUNDS * MAX_TOOL_CALLS_PER_ROUND

const NOT_RUN =
  'Not run: the tool call limit for this review is used up. Answer with what you have.'

export interface CreateReviewAgentAskParams {
  agent: ReviewAgent
  log: LogWideEvent
  sharedFields: WideEventFields
  timeoutMs?: number
}

// Asks the review agent of the harness, and logs one `agent call` event for
// each ask. The tools run here, so the harness does not know GitHub.
export function createReviewAgentAsk({
  agent,
  log,
  sharedFields,
  timeoutMs = REVIEW_AGENT_TIMEOUT_MS,
}: CreateReviewAgentAskParams): AskModel {
  return async ({model, system, prompt, tools, eventFields = {}}) => {
    // On a deployed Worker the clock moves only at I/O, so this measures the
    // wait for the harness and not the CPU time.
    const startedAt = Date.now()
    const base = {event: 'agent call', ...sharedFields, ...eventFields}
    const runner = tools === undefined ? undefined : createToolRunner(tools)
    const request: ReviewAgentRequest = {
      prompt,
      system,
      model,
      ...(tools === undefined || runner === undefined
        ? {}
        : {tools: tools.definitions, runTool: runner.runTool, maxSteps: MAX_STEPS}),
    }
    try {
      const answer = parseAnswer(
        await askWithTimeLimit({agent, request, timeoutMs, onTimeout: () => runner?.stop()}),
      )
      const result = toResult({answer, reads: runner?.reads() ?? []})
      log({
        ...base,
        outcome: 'error' in result ? 'unanswered' : 'success',
        reason: 'error' in result ? String(result.error) : undefined,
        durationMs: Date.now() - startedAt,
        toolCalls: answer.toolCalls,
        agentModel: answer.model,
        inputTokens: answer.inputTokens,
        outputTokens: answer.outputTokens,
        reasoningTokens: answer.reasoningTokens,
        cachedInputTokens: answer.cachedInputTokens,
        costUsd: answer.costUsd,
      })
      return result
    } catch (error) {
      log({
        ...base,
        outcome: 'error',
        reason: String(error),
        durationMs: Date.now() - startedAt,
        toolCalls: runner?.callCount() ?? 0,
      })
      return {error, usage: NO_USAGE}
    }
  }
}

interface ToolRunner {
  runTool: NonNullable<ReviewAgentRequest['runTool']>
  // After this, each tool call rejects, so the harness ends the turn and makes
  // no more model calls for it.
  stop: () => void
  callCount: () => number
  // Every path that a tool looked up, once per path.
  reads: () => FileRead[]
}

// Keeps the limits of the tool loop: the count of tool calls, and the
// characters of tool output that one ask sends to the model.
function createToolRunner(tools: ReviewTools): ToolRunner {
  let callCount = 0
  let outputBudget = MAX_TOOL_OUTPUT_CHARS
  let stopped = false
  const reads = new Map<string, FileRead>()
  return {
    runTool: async (call) => {
      if (stopped) {
        throw new Error('The time limit of the review agent is over.')
      }
      callCount += 1
      if (callCount > MAX_TOOL_CALLS) {
        return {content: NOT_RUN}
      }
      const output = await tools
        .run(call)
        .catch((error: unknown): ToolOutput => ({content: `The tool failed: ${String(error)}`}))
      if (output.read !== undefined) {
        reads.set(output.read.path, output.read)
      }
      const content =
        output.content.length <= outputBudget
          ? output.content
          : `${cutText(output.content, Math.max(0, outputBudget))}${CUT_NOTE}`
      outputBudget -= output.content.length
      return {content}
    },
    stop: () => {
      stopped = true
    },
    callCount: () => callCount,
    reads: () => [...reads.values()],
  }
}

interface AskWithTimeLimitParams {
  agent: ReviewAgent
  request: ReviewAgentRequest
  timeoutMs: number
  onTimeout: () => void
}

// Only a failed call is temporary. A new attempt after the time limit would
// pay for the same model calls again.
async function askWithTimeLimit({
  agent,
  request,
  timeoutMs,
  onTimeout,
}: AskWithTimeLimitParams): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      onTimeout()
      reject(new ReviewAgentError(`The review agent did not answer in ${timeoutMs} ms`, false))
    }, timeoutMs)
  })
  const ask = agent.ask(request).catch((error: unknown) => {
    throw new ReviewAgentError(`The call to the review agent failed: ${String(error)}`, true)
  })
  try {
    return await Promise.race([ask, timeout])
  } finally {
    clearTimeout(timer)
  }
}

function parseAnswer(value: unknown): ReviewAgentAnswer {
  const parsed = reviewAgentAnswerSchema.safeParse(value)
  if (!parsed.success) {
    throw new ReviewAgentError(
      `The review agent's answer has an unexpected shape: ${z.prettifyError(parsed.error)}`,
      false,
    )
  }
  return parsed.data
}

interface ToResultParams {
  answer: ReviewAgentAnswer
  reads: FileRead[]
}

function toResult({answer, reads}: ToResultParams): AskModelResult {
  const usage = toCompletionUsage(answer)
  if (answer.status === 'unanswered') {
    const reason = answer.reason ?? 'no reason given'
    return {error: new ReviewAgentError(`The review agent did not answer: ${reason}`, false), usage}
  }
  if (!answer.text) {
    return {error: new ReviewAgentError('The review agent gave an empty answer', false), usage}
  }
  return {text: answer.text, usage, reads}
}

// The cost table counts cached input as prompt tokens and reasoning as
// completion tokens, as OpenRouter does.
function toCompletionUsage(answer: ReviewAgentAnswer): CompletionUsage {
  return {
    promptTokens: answer.inputTokens + answer.cachedInputTokens,
    completionTokens: answer.outputTokens + answer.reasoningTokens,
    costUsd: answer.costUsd,
  }
}
