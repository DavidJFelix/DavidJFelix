const DATA_LINE = /^data: ?(.*?)(\r?)$/

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

function parseChunk(payload: string): Record<string, unknown> | undefined {
  try {
    const chunk: unknown = JSON.parse(payload)
    return isRecord(chunk) ? chunk : undefined
  } catch {
    return undefined
  }
}

// In revision.city, text that is only white space fails as an empty answer, so
// it counts as no answer.
const hasAnswer = (delta: Record<string, unknown>): boolean =>
  (typeof delta.content === 'string' && delta.content.trim() !== '') ||
  (Array.isArray(delta.tool_calls) && delta.tool_calls.length > 0)

export interface EmptyStopCheckParams {
  // With this, the finish of an empty stop becomes `length`.
  isCut: boolean
  onEmptyStop: () => void
}

// Returns a function that reads the complete events of one OpenRouter reply in
// order. An empty stop is a `stop` finish after no text and no tool call.
// OpenCode 2.5.1 reads only the first choice, and so does this check.
export function emptyStopCheck({
  isCut,
  onEmptyStop,
}: EmptyStopCheckParams): (events: string) => string {
  let isAnswered = false
  let isFinished = false
  const readLine = (line: string): string => {
    const [, payload = '', lineEnd = ''] = DATA_LINE.exec(line) ?? []
    const chunk = isFinished ? undefined : parseChunk(payload)
    const [choice, ...otherChoices] = Array.isArray(chunk?.choices) ? chunk.choices : []
    if (chunk === undefined || !isRecord(choice)) {
      return line
    }
    isAnswered ||= isRecord(choice.delta) && hasAnswer(choice.delta)
    if (choice.finish_reason === undefined || choice.finish_reason === null) {
      return line
    }
    isFinished = true
    if (choice.finish_reason !== 'stop' || isAnswered) {
      return line
    }
    onEmptyStop()
    if (!isCut) {
      return line
    }
    const cutChunk = {...chunk, choices: [{...choice, finish_reason: 'length'}, ...otherChoices]}
    return `data: ${JSON.stringify(cutChunk)}${lineEnd}`
  }
  return (events) => events.split('\n').map(readLine).join('\n')
}
