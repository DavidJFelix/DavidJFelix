// The fields of a message in the harness transcript that an answer reads. Only
// an assistant message has the content parts, the tokens and the cost. The
// idle message at the end of a failed run has its error.
export interface TranscriptMessage {
  type: string
  content?: readonly {type: string}[]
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
