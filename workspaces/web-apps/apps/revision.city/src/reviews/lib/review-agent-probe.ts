import {z} from 'zod'
import type {ToolDefinition} from './openrouter'
import type {RepositorySnapshot} from './repository-snapshot'
import {createReviewTools, type ReviewToolCall} from './review-tools'
import type {LogWideEvent, WideEventFields} from './wide-event'

// A request to the `ReviewAgent` Durable Object in the harness Worker
// (workspaces/harnesses/opencode). The model sees only `system` and `tools`.
export interface ReviewAgentRequest {
  prompt: string
  system: string
  tools: readonly ToolDefinition[]
  // The harness calls this function through Workers RPC for each tool call. A
  // rejection ends the turn, so a tool puts its errors in `content`.
  runTool: (call: ReviewToolCall) => Promise<{content: string}>
  // The most model calls for the request.
  maxSteps: number
}

// The method of the `ReviewAgent` Durable Object that a review calls.
export interface ReviewAgent {
  ask: (request: ReviewAgentRequest) => Promise<unknown>
}

// The harness Worker has its own deploy, so its answer can change before this
// code does.
const reviewAgentAnswerSchema = z.object({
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

const PROBE_SYSTEM = 'You check that the tools of a code review work.'

const PROBE_PROMPT =
  'Call list_directory one time with the path "". Then reply with only the number of entries that it lists.'

// The tool call, the answer, and one more model call if the model calls a tool
// again.
const PROBE_MAX_STEPS = 3

// The first prompt after a deploy loads OpenCode, and then the model answers.
const PROBE_TIMEOUT_MS = 120_000

const LOGGED_ANSWER_CHARS = 200

export interface ProbeReviewAgentParams {
  agent: ReviewAgent
  // The snapshot of the head commit that the tools read.
  loadSnapshot: () => Promise<RepositorySnapshot | undefined>
  log: LogWideEvent
  sharedFields: WideEventFields
  timeoutMs?: number
}

// Does not throw: a probe that fails only logs an event.
export async function probeReviewAgent({
  agent,
  loadSnapshot,
  log,
  sharedFields,
  timeoutMs = PROBE_TIMEOUT_MS,
}: ProbeReviewAgentParams): Promise<void> {
  const startedAt = Date.now()
  const base = {event: 'review agent probe', ...sharedFields}
  try {
    const answer = reviewAgentAnswerSchema.parse(
      await rejectAfter({promise: askWithTools({agent, loadSnapshot}), timeoutMs}),
    )
    log({
      ...base,
      outcome: answer.status === 'done' ? 'success' : 'unanswered',
      durationMs: Date.now() - startedAt,
      agentModel: answer.model,
      answer: answer.text?.slice(0, LOGGED_ANSWER_CHARS),
      reason: answer.reason,
      toolCalls: answer.toolCalls,
      inputTokens: answer.inputTokens,
      outputTokens: answer.outputTokens,
      reasoningTokens: answer.reasoningTokens,
      cachedInputTokens: answer.cachedInputTokens,
      costUsd: answer.costUsd,
    })
  } catch (error) {
    log({...base, outcome: 'error', durationMs: Date.now() - startedAt, error: String(error)})
  }
}

type AskWithToolsParams = Pick<ProbeReviewAgentParams, 'agent' | 'loadSnapshot'>

async function askWithTools({agent, loadSnapshot}: AskWithToolsParams): Promise<unknown> {
  const snapshot = await loadSnapshot()
  if (snapshot === undefined) {
    throw new Error('GitHub cut the tree of the head commit, so the tools cannot read it')
  }
  const tools = createReviewTools(snapshot)
  return agent.ask({
    prompt: PROBE_PROMPT,
    system: PROBE_SYSTEM,
    tools: tools.definitions,
    runTool: async (call) => ({content: (await tools.run(call)).content}),
    maxSteps: PROBE_MAX_STEPS,
  })
}

interface RejectAfterParams<Value> {
  promise: Promise<Value>
  timeoutMs: number
}

async function rejectAfter<Value>({promise, timeoutMs}: RejectAfterParams<Value>): Promise<Value> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`The review agent did not answer in ${timeoutMs} ms`))
    }, timeoutMs)
  })
  try {
    return await Promise.race([promise, timeout])
  } finally {
    clearTimeout(timer)
  }
}
