import * as z from 'zod'
import type {AnswerShape, AskModel, AskModelResult} from './ask-model'
import {type CompletionUsage, hasJsonObjectStart, NO_USAGE, type ToolDefinition} from './openrouter'
import type {FileRead} from './repository-snapshot'
import {cutText, type ReviewToolCall, type ReviewTools, type ToolOutput} from './review-tools'
import {
  ANSWER_NOW_NOTE,
  EMPTY_SUBMIT_NOTE,
  isEmptyObjectText,
  MAX_TOOL_OUTPUT_CHARS,
  SUBMIT_ANSWER_TOOL,
  SUBMIT_NOW_NOTE,
} from './tool-loop'
import type {LogWideEvent, WideEventFields} from './wide-event'

// A request to the `ReviewAgent` Durable Object in the harness Worker
// (workspaces/harnesses/opencode). The model sees only `system` and `tools`.
export interface ReviewAgentRequest {
  prompt: string
  system: string
  // An OpenRouter model id. Without it, the harness uses its own default.
  model?: string
  tools?: readonly AgentToolDefinition[]
  // The harness calls this function through Workers RPC for each tool call. A
  // rejection fails the turn, so a tool puts its errors in `content`.
  runTool?: (call: AgentToolCall) => Promise<ToolResult>
  // The most model calls for the request.
  maxSteps?: number
  // After a reply that the length limit cut, the harness makes one answer call
  // without reasoning. That call has only this tool, and the note is its last
  // message. An older harness ignores it.
  answerTool?: {name: string; note: string}
  // Milliseconds from the start of the request. At this time the harness cuts
  // the model call that runs, except the answer call, and the next model call
  // is the answer call. An older harness ignores it.
  answerDeadlineMs?: number
}

// OpenCode refuses a call whose arguments do not match `parameters`, and the
// model then answers again. So OpenCode keeps the open schema of submit_answer,
// and the model sees `modelParameters`. An older harness ignores it.
interface AgentToolDefinition extends ToolDefinition {
  modelParameters?: AnswerShape
}

interface AgentToolCall extends ReviewToolCall {
  // The model call that made the tool call, from 1. An older harness sends
  // none, and then each call counts as its own step.
  step?: number
  answerCallWithoutReasoning?: true
  // The harness cut a model call at the answer deadline before this call.
  deadlineCut?: true
  // The harness read an empty stop as a cut reply before this call.
  emptyStopCut?: true
}

interface ToolResult {
  content: string
  // The harness then makes no more model calls.
  endTurn?: true
  // From the next model call on, the model can call only this tool, and must
  // call it. An older harness ignores it.
  onlyTool?: string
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
  answerCallWithoutReasoning: z.boolean().optional(),
  // The token counts and the cost leave out the model call that the harness
  // cut at the answer deadline: OpenRouter sends the usage at the end of the
  // stream.
  deadlineCut: z.boolean().optional(),
  // The answer call followed a reply that ended with finish reason `stop` and
  // had no text and no tool call.
  emptyStopCut: z.boolean().optional(),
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

// The last minute of an ask is for the answer call. The longest answer of a
// forced call so far (1,408 tokens) takes about 24 s at 60 tokens per second.
const ANSWER_CALL_MS = 60_000

// Each step sends the whole conversation again, so the budget also bounds the
// cost. In the first reviews through the harness, an ask that ended before the
// step limit made at most 10 tool calls.
const TOOL_CALL_BUDGET = 10

// By the third, the model has ignored two notes.
const REFUSED_STEPS_TO_END = 3
const EMPTY_SUBMIT_STEPS_TO_END = 3

const MAX_STEPS_THAT_GO_ON =
  TOOL_CALL_BUDGET + REFUSED_STEPS_TO_END - 1 + EMPTY_SUBMIT_STEPS_TO_END - 1

// One step past the most that the tool results allow, so OpenCode never takes the tools away.
const MAX_STEPS = MAX_STEPS_THAT_GO_ON + 2

// The reason of a harness answer after `endTurn` (caller-tools.ts in the harness).
const ENDED_BY_CALLER = 'ended by the caller'

const BUDGET_USED_UP = 'the tool budget for this review is used up'

const NOT_RUN_OVER_BUDGET = `Not run: ${BUDGET_USED_UP}. ${ANSWER_NOW_NOTE}`

const CUT_OVER_BUDGET = `\n(Cut: ${BUDGET_USED_UP}.) ${ANSWER_NOW_NOTE}`

const LAST_READ = `\n\n${ANSWER_NOW_NOTE}`

const ANSWER_ONLY: Pick<ToolResult, 'onlyTool'> = {onlyTool: SUBMIT_ANSWER_TOOL.name}

const ANSWER_TOOL = {name: SUBMIT_ANSWER_TOOL.name, note: ANSWER_NOW_NOTE}

const ANSWER_IN = 'Your answer is in. End your turn now, with no more tool calls and no text.'

const NOT_RUN_AFTER_ANSWER = `Not run: ${ANSWER_IN}`

const ASK_FOR_ANSWER_AGAIN = `${EMPTY_SUBMIT_NOTE} ${SUBMIT_NOW_NOTE}`

// The agent call event keeps the start of a final text that gave no answer, so
// a query can count provider messages in place of answers.
const FINAL_TEXT_CHARS = 200

type AnswerSource = 'submit' | 'text' | 'none'

// How the turn of an ask ended, for the `agent call` event.
// `answer-only-ignored`: the model ended the turn with no answer after the
// tools were only submit_answer.
type EndedBy =
  | RunnerEnd
  | 'end-ignored'
  | 'answer-only-ignored'
  | 'time-limit'
  | 'model'
  | 'harness'
  | 'error'

type RunnerEnd = 'answer' | NoAnswerEnd

type NoAnswerEnd = 'budget' | 'empty-submits'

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
  return async ({model, system, prompt, tools, answerShape, eventFields = {}}) => {
    // On a deployed Worker the clock moves only at I/O, so this measures the
    // wait for the harness and not the CPU time.
    const startedAt = Date.now()
    const base = {event: 'agent call', ...sharedFields, ...eventFields}
    // The answer comes in as a submit_answer call, as in the tool loop, also
    // for an ask without read tools: the final text of the model is often not
    // the JSON answer.
    const runner = createToolRunner(tools)
    const request: ReviewAgentRequest = {
      prompt,
      system,
      model,
      tools: [
        ...(tools?.definitions ?? []),
        answerShape === undefined
          ? SUBMIT_ANSWER_TOOL
          : {...SUBMIT_ANSWER_TOOL, modelParameters: answerShape},
      ],
      runTool: runner.runTool,
      maxSteps: MAX_STEPS,
      answerTool: ANSWER_TOOL,
      answerDeadlineMs: Math.max(0, timeoutMs - ANSWER_CALL_MS),
    }
    const runFields = () => ({
      durationMs: Date.now() - startedAt,
      emptySubmits: runner.emptySubmits(),
      refusedSteps: runner.refusedSteps(),
      budgetEnded: runner.budgetEnded(),
      answerOnly: runner.answerOnly(),
      answerCallWithoutReasoning: runner.answerCallWithoutReasoning(),
      deadlineCut: runner.deadlineCut(),
      emptyStopCut: runner.emptyStopCut(),
    })
    try {
      const answer = parseAnswer(
        await askWithTimeLimit({agent, request, timeoutMs, onTimeout: runner.stop}),
      )
      const {result, answerSource, finalText} = toResult({
        answer,
        submitted: runner.submitted(),
        reads: runner.reads(),
        endedWithoutAnswer: runner.endedWithoutAnswer(),
      })
      log({
        ...base,
        outcome: 'error' in result ? 'unanswered' : 'success',
        reason: 'error' in result ? String(result.error) : answer.reason,
        answerSource,
        endedBy: describeEnd({
          answer,
          runnerEnd: runner.ended(),
          answerOnly: runner.answerOnly(),
        }),
        finalText,
        ...runFields(),
        answerCallWithoutReasoning:
          answer.answerCallWithoutReasoning ?? runner.answerCallWithoutReasoning(),
        deadlineCut: answer.deadlineCut ?? runner.deadlineCut(),
        emptyStopCut: answer.emptyStopCut ?? runner.emptyStopCut(),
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
      // A submitted answer stays the answer when the model call after it
      // fails or passes the time limit. The harness then gives no usage.
      const submitted = runner.submitted()
      log({
        ...base,
        outcome: submitted === undefined ? 'error' : 'success',
        reason: String(error),
        answerSource: submitted === undefined ? 'none' : 'submit',
        endedBy: runner.timedOut() ? 'time-limit' : 'error',
        ...runFields(),
        toolCalls: runner.callCount(),
      })
      return submitted === undefined
        ? {error, usage: NO_USAGE}
        : {text: submitted, usage: NO_USAGE, reads: runner.reads()}
    }
  }
}

interface ToolRunner {
  runTool: NonNullable<ReviewAgentRequest['runTool']>
  // After this, each tool call rejects, so the harness ends the turn and makes
  // no more model calls for it.
  stop: () => void
  timedOut: () => boolean
  // Set when a tool result ended the turn.
  ended: () => RunnerEnd | undefined
  endedWithoutAnswer: () => NoAnswerEnd | undefined
  // Every call that came to runTool, submit_answer calls included.
  callCount: () => number
  // Every path that a tool looked up, once per path.
  reads: () => FileRead[]
  // The arguments of the first submit_answer call that had an answer.
  submitted: () => string | undefined
  emptySubmits: () => number
  refusedSteps: () => number
  // True when a read tool call was cut or not run because a budget was used up.
  budgetEnded: () => boolean
  // True when a tool result asked the harness to allow only submit_answer.
  answerOnly: () => boolean
  // The marks of the harness on the tool calls. Without a tool call after
  // them, as at the time limit, they stay false.
  answerCallWithoutReasoning: () => boolean
  deadlineCut: () => boolean
  emptyStopCut: () => boolean
}

// Counts the steps that hold at least one call of a kind.
function createStepCounter() {
  let count = 0
  let lastStep: number | undefined
  return {
    add: (step: number | undefined) => {
      if (step === undefined || step !== lastStep) {
        count += 1
        lastStep = step
      }
    },
    count: () => count,
  }
}

// The budgets end the review through the tool results, which tell the model
// to submit its answer. OpenCode's step limit is only a backstop.
function createToolRunner(tools: ReviewTools | undefined): ToolRunner {
  let callCount = 0
  let readCount = 0
  let outputBudget = MAX_TOOL_OUTPUT_CHARS
  let stopped = false
  let submitted: string | undefined
  let emptySubmits = 0
  const emptySubmitSteps = createStepCounter()
  const refusedSteps = createStepCounter()
  let budgetEnded = false
  let answerOnly = false
  let answerCallWithoutReasoning = false
  let deadlineCut = false
  let emptyStopCut = false
  let endedWithoutAnswer: NoAnswerEnd | undefined
  const ended = () => (submitted === undefined ? endedWithoutAnswer : 'answer')
  const reads = new Map<string, FileRead>()

  const submit = (call: AgentToolCall): string => {
    if (submitted !== undefined) {
      return ANSWER_IN
    }
    if (isEmptyObjectText(call.arguments)) {
      emptySubmits += 1
      emptySubmitSteps.add(call.step)
      if (emptySubmitSteps.count() >= EMPTY_SUBMIT_STEPS_TO_END) {
        endedWithoutAnswer ??= 'empty-submits'
      }
      return ASK_FOR_ANSWER_AGAIN
    }
    submitted = call.arguments
    return ANSWER_IN
  }

  const read = async (call: AgentToolCall): Promise<string> => {
    if (submitted !== undefined) {
      return NOT_RUN_AFTER_ANSWER
    }
    if (
      endedWithoutAnswer !== undefined ||
      tools === undefined ||
      readCount >= TOOL_CALL_BUDGET ||
      outputBudget <= 0
    ) {
      budgetEnded = true
      answerOnly = true
      refusedSteps.add(call.step)
      if (refusedSteps.count() >= REFUSED_STEPS_TO_END) {
        endedWithoutAnswer ??= 'budget'
      }
      return NOT_RUN_OVER_BUDGET
    }
    readCount += 1
    const output = await tools
      .run(call)
      .catch((error: unknown): ToolOutput => ({content: `The tool failed: ${String(error)}`}))
    if (output.read !== undefined) {
      reads.set(output.read.path, output.read)
    }
    const fits = output.content.length <= outputBudget
    const content = fits
      ? output.content
      : `${cutText(output.content, Math.max(0, outputBudget))}${CUT_OVER_BUDGET}`
    outputBudget -= output.content.length
    budgetEnded ||= !fits
    const isLastRead = readCount >= TOOL_CALL_BUDGET || outputBudget <= 0
    answerOnly ||= isLastRead
    return fits && isLastRead ? `${content}${LAST_READ}` : content
  }

  return {
    runTool: async (call) => {
      if (stopped) {
        throw new Error('The time limit of the review agent is over.')
      }
      callCount += 1
      answerCallWithoutReasoning ||= call.answerCallWithoutReasoning === true
      deadlineCut ||= call.deadlineCut === true
      emptyStopCut ||= call.emptyStopCut === true
      const content = call.name === SUBMIT_ANSWER_TOOL.name ? submit(call) : await read(call)
      return {
        content,
        ...(ended() === undefined ? {} : {endTurn: true}),
        ...(answerOnly ? ANSWER_ONLY : {}),
      }
    },
    stop: () => {
      stopped = true
    },
    timedOut: () => stopped,
    ended,
    endedWithoutAnswer: () => endedWithoutAnswer,
    callCount: () => callCount,
    reads: () => [...reads.values()],
    submitted: () => submitted,
    emptySubmits: () => emptySubmits,
    refusedSteps: refusedSteps.count,
    budgetEnded: () => budgetEnded,
    answerOnly: () => answerOnly,
    answerCallWithoutReasoning: () => answerCallWithoutReasoning,
    deadlineCut: () => deadlineCut,
    emptyStopCut: () => emptyStopCut,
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
  submitted?: string
  reads: FileRead[]
  endedWithoutAnswer?: NoAnswerEnd
}

interface AskOutcome {
  result: AskModelResult
  answerSource: AnswerSource
  finalText?: string
}

// As the tool loop does, a final text with a JSON object counts as the answer
// when no submit_answer call had one.
function toResult({answer, submitted, reads, endedWithoutAnswer}: ToResultParams): AskOutcome {
  const usage = toCompletionUsage(answer)
  if (submitted !== undefined) {
    return {result: {text: submitted, usage, reads}, answerSource: 'submit'}
  }
  const text = answer.text ?? ''
  if (answer.status === 'done' && hasJsonObjectStart(text)) {
    return {result: {text, usage, reads}, answerSource: 'text'}
  }
  return {
    result: {error: describeMissingAnswer({answer, endedWithoutAnswer}), usage},
    answerSource: 'none',
    finalText: text === '' ? undefined : text.slice(0, FINAL_TEXT_CHARS),
  }
}

const NO_ANSWER_END_REASONS: Readonly<Record<NoAnswerEnd, string>> = {
  budget: `the tool budget refused tool calls in ${REFUSED_STEPS_TO_END} steps`,
  'empty-submits': `submit_answer calls in ${EMPTY_SUBMIT_STEPS_TO_END} steps had no answer`,
}

interface DescribeMissingAnswerParams {
  answer: ReviewAgentAnswer
  endedWithoutAnswer?: NoAnswerEnd
}

function describeMissingAnswer({
  answer: {status, text, reason},
  endedWithoutAnswer,
}: DescribeMissingAnswerParams): ReviewAgentError {
  const message =
    status === 'unanswered'
      ? `The review agent did not answer: ${reason ?? 'no reason given'}`
      : endedWithoutAnswer === undefined
        ? text
          ? 'The review agent gave no JSON answer'
          : 'The review agent gave an empty answer'
        : `The review ended with no answer because ${NO_ANSWER_END_REASONS[endedWithoutAnswer]}`
  return new ReviewAgentError(message, false)
}

interface DescribeEndParams {
  answer: ReviewAgentAnswer
  runnerEnd?: RunnerEnd
  answerOnly: boolean
}

function describeEnd({answer, runnerEnd, answerOnly}: DescribeEndParams): EndedBy {
  if (answer.status === 'unanswered') {
    return 'harness'
  }
  if (runnerEnd === undefined) {
    return answerOnly ? 'answer-only-ignored' : 'model'
  }
  return answer.reason === ENDED_BY_CALLER ? runnerEnd : 'end-ignored'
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
