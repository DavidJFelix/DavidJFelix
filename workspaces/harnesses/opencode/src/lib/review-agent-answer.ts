// The fields of a message in the harness transcript that an answer reads. Only
// an assistant message has the content parts, the tokens and the cost. The
// idle message at the end of a failed run has its error.
export interface TranscriptMessage {
  type: string
  content?: readonly {type: string}[]
  finish?: string
  tokens?: {
    input: number
    output: number
    reasoning: number
    cache: {read: number; write: number}
  }
  cost?: number
  error?: {message: string}
}

export interface AnswerUsage {
  inputTokens: number
  outputTokens: number
  reasoningTokens: number
  cachedInputTokens: number
  costUsd: number
}

export interface ReviewAgentAnswer extends AnswerUsage {
  status: 'done' | 'unanswered'
  text?: string
  reason?: string
  model: string
  toolCalls: number
  answerCallWithoutReasoning: boolean
  // The harness cut a model call at the answer deadline. The token counts and
  // the cost leave that call out.
  deadlineCut: boolean
  // The answer call followed a reply that ended with finish reason `stop` and
  // had no text and no tool call.
  emptyStopCut: boolean
}

const NO_USAGE: AnswerUsage = {
  inputTokens: 0,
  outputTokens: 0,
  reasoningTokens: 0,
  cachedInputTokens: 0,
  costUsd: 0,
}

// One answer can take more than one model call, so this adds the usage of all
// the messages.
export const summarizeUsage = (messages: readonly TranscriptMessage[]): AnswerUsage =>
  messages.reduce<AnswerUsage>(
    (total, {tokens, cost}) => ({
      inputTokens: total.inputTokens + (tokens?.input ?? 0),
      outputTokens: total.outputTokens + (tokens?.output ?? 0),
      reasoningTokens: total.reasoningTokens + (tokens?.reasoning ?? 0),
      cachedInputTokens: total.cachedInputTokens + (tokens?.cache.read ?? 0),
      costUsd: total.costUsd + (cost ?? 0),
    }),
    NO_USAGE,
  )

export const countToolCalls = (messages: readonly TranscriptMessage[]): number =>
  messages.flatMap(({content = []}) => content).filter(({type}) => type === 'tool').length

// A run that failed before its first model call, as with a model that OpenCode
// does not know, has its error only on the idle message.
export const runError = (messages: readonly TranscriptMessage[]): string | undefined =>
  messages.findLast(({type}) => type === 'idle')?.error?.message

// OpenCode keeps the reasoning tokens out of the output tokens.
const lastTokens = (messages: readonly TranscriptMessage[], finish: string): number | undefined => {
  const tokens = messages.findLast(
    (message) => message.type === 'assistant' && message.finish === finish,
  )?.tokens
  return tokens === undefined ? undefined : tokens.output + tokens.reasoning
}

interface CutReasonParams {
  messages: readonly TranscriptMessage[]
  isAnswerCall: boolean
}

// The provider can cut a reply before the cap of the model call, so the reason
// gives the count.
export function cutReason({messages, isAnswerCall}: CutReasonParams): string {
  const reply = isAnswerCall ? 'the answer call without reasoning' : 'the model reply'
  const tokens = lastTokens(messages, 'length')
  const count = tokens === undefined ? '' : ` after ${tokens} output tokens`
  return `The provider cut ${reply}${count} (finish reason length).`
}

export function emptyStopReason(messages: readonly TranscriptMessage[]): string {
  const tokens = lastTokens(messages, 'stop')
  const count = tokens === undefined ? '' : `, ${tokens} output tokens`
  return `The answer call without reasoning gave no answer (finish reason stop, no text and no tool call${count}).`
}
