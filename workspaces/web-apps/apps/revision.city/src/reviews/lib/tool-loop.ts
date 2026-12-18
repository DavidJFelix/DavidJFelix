import type {AskModel, AskModelResult} from './ask-model'
import {
  addUsage,
  type Chat,
  type ChatMessage,
  type ChatReply,
  type ChatRequest,
  type CompletionUsage,
  hasJsonObjectStart,
  MAX_ANSWER_TOKENS,
  NO_USAGE,
  OpenRouterError,
  type ToolCall,
  type ToolDefinition,
} from './openrouter'
import type {FileRead} from './repository-snapshot'
import {cutText, type ReviewTools, type ToolOutput} from './review-tools'

// Each round re-sends the whole conversation, so these limits also bound the
// cost of one chunk review.
export const MAX_TOOL_ROUNDS = 4
export const MAX_TOOL_CALLS_PER_ROUND = 6
export const MAX_TOOL_OUTPUT_CHARS = 48_000

export const CUT_NOTE =
  '\n(Cut: the tool output limit for this review is used up. Answer with what you have.)'

export const SUBMIT_NOW_NOTE =
  'Call submit_answer with the JSON answer that the instructions give. Leave out each finding that you could not check.'

export const ANSWER_NOW_NOTE = `The other tools are off now. ${SUBMIT_NOW_NOTE}`

// When the tools went off, a model that still wanted to read files wrote its
// tool calls as text, which does not parse as an answer. With the answer as a
// tool call, the last round can make the model call this tool and nothing else.
export const SUBMIT_ANSWER_TOOL: ToolDefinition = {
  name: 'submit_answer',
  description:
    'Submits your answer. The arguments are the JSON answer that the instructions give. Call it once, when you are done.',
  parameters: {type: 'object', additionalProperties: true},
}

const NOT_RUN: ToolOutput = {content: 'Not run: too many tool calls in one turn.'}

export const EMPTY_SUBMIT_NOTE =
  'Not submitted: the submit_answer call had no answer in its arguments.'

const NOT_RUN_AFTER_SUBMIT = 'Not run: submit_answer was in the same turn.'

export interface CreateToolLoopParams {
  chat: Chat
}

export function createToolLoop({chat}: CreateToolLoopParams): AskModel {
  return ({model, system, prompt, tools, eventFields = {}}) =>
    continueToolLoop({
      chat,
      model,
      tools,
      eventFields,
      messages: [
        {role: 'system', content: system},
        {role: 'user', content: prompt},
      ],
      round: 0,
      usage: NO_USAGE,
      outputBudget: MAX_TOOL_OUTPUT_CHARS,
      reads: [],
      askedForMissingAnswer: false,
    })
}

interface ToolLoopState {
  chat: Chat
  model: string
  tools?: ReviewTools
  eventFields: NonNullable<ChatRequest['eventFields']>
  messages: readonly ChatMessage[]
  round: number
  usage: CompletionUsage
  outputBudget: number
  reads: readonly FileRead[]
  askedForMissingAnswer: boolean
}

async function continueToolLoop(state: ToolLoopState): Promise<AskModelResult> {
  const {chat, model, tools, eventFields, messages, round, outputBudget} = state
  const mayCallTools = round < MAX_TOOL_ROUNDS && outputBudget > 0 && !state.askedForMissingAnswer
  const reply = await chat({
    model,
    eventFields: {...eventFields, round},
    ...(tools === undefined
      ? {messages}
      : mayCallTools
        ? {messages, tools: [...tools.definitions, SUBMIT_ANSWER_TOOL], toolChoice: 'auto'}
        : answerNowRequest(messages)),
  }).catch(toFailure)
  if ('error' in reply) {
    return {error: reply.error, usage: state.usage}
  }
  const usage = addUsage(state.usage, reply.usage)
  const submitted = reply.toolCalls.find(isSubmitAnswer)
  const isLastReply =
    tools === undefined || !mayCallTools || reply.toolCalls.length === 0 || submitted !== undefined
  // A last reply that stopped at the token limit counts as cut: a submit_answer
  // call cut there has arguments that do not parse.
  if (isLastReply && isCutReply(reply)) {
    return answerWithoutReasoning({...state, usage})
  }
  if (
    isLastReply &&
    tools !== undefined &&
    !state.askedForMissingAnswer &&
    isSubmitWithoutAnswer(reply)
  ) {
    return askForAnswerAgain({...state, usage}, reply)
  }
  if (isLastReply) {
    return toAnswer({reply, usage, reads: state.reads})
  }
  const outputs = await Promise.all(
    reply.toolCalls.map((call, index) =>
      index < MAX_TOOL_CALLS_PER_ROUND ? tools.run(call) : Promise.resolve(NOT_RUN),
    ),
  ).catch(toFailure)
  if ('error' in outputs) {
    return {error: outputs.error, usage}
  }
  const contents = fitToBudget(
    outputs.map((output) => output.content),
    outputBudget,
  )
  return continueToolLoop({
    ...state,
    messages: [
      ...messages,
      assistantMessage(reply),
      ...reply.toolCalls.map((call, index): ChatMessage => ({
        role: 'tool',
        toolCallId: call.id,
        content: contents[index],
      })),
    ],
    round: round + 1,
    usage,
    outputBudget: outputs.reduce((budget, output) => budget - output.content.length, outputBudget),
    reads: [...state.reads, ...outputs.flatMap((output) => (output.read ? [output.read] : []))],
  })
}

// A model can call submit_answer with no arguments after it chose its findings
// in its reasoning; the findings then do not get to the review. The next call
// keeps the conversation, so the model can send the same answer again.
function askForAnswerAgain(state: ToolLoopState, reply: ChatReply): Promise<AskModelResult> {
  return continueToolLoop({
    ...state,
    messages: [
      ...state.messages,
      assistantMessage(reply),
      ...reply.toolCalls.map((call): ChatMessage => ({
        role: 'tool',
        toolCallId: call.id,
        content: isSubmitAnswer(call) ? EMPTY_SUBMIT_NOTE : NOT_RUN_AFTER_SUBMIT,
      })),
    ],
    round: state.round + 1,
    askedForMissingAnswer: true,
  })
}

// A JSON answer in the text is an answer, so only a reply without one asks
// again.
function isSubmitWithoutAnswer(reply: ChatReply): boolean {
  const submitted = reply.toolCalls.find(isSubmitAnswer)
  return (
    submitted !== undefined &&
    isEmptyObjectText(submitted.arguments) &&
    !hasJsonObjectStart(reply.content)
  )
}

// A reasoning model can use all of the output token limit to reason, and a
// second run of the review often did the same. This call asks for the answer
// without reasoning, from the files that the model read before the cut. An
// answer without reasoning is short, so it costs less than a second run.
async function answerWithoutReasoning(state: ToolLoopState): Promise<AskModelResult> {
  const {chat, model, tools, eventFields, messages, round, reads} = state
  const reply = await chat({
    model,
    eventFields: {...eventFields, round},
    reasoning: 'off',
    ...(tools === undefined ? {messages} : answerNowRequest(messages)),
  }).catch(toFailure)
  if ('error' in reply) {
    return {error: reply.error, usage: state.usage}
  }
  const usage = addUsage(state.usage, reply.usage)
  if (isCutReply(reply)) {
    const error = answerText(reply) === '' ? describeEmptyAnswer(reply) : describeCutAnswer(reply)
    return {error, usage}
  }
  return toAnswer({reply, usage, reads})
}

// A provider gave finish reason tool_calls for a reply that used all of MAX_ANSWER_TOKENS.
function isCutReply({finishReason, usage}: ChatReply): boolean {
  return finishReason === 'length' || usage.completionTokens >= MAX_ANSWER_TOKENS
}

interface ToAnswerParams {
  reply: ChatReply
  usage: CompletionUsage
  reads: readonly FileRead[]
}

function toAnswer({reply, usage, reads}: ToAnswerParams): AskModelResult {
  const text = answerText(reply)
  if (text === '') {
    return {error: describeEmptyAnswer(reply), usage}
  }
  const uniqueReads = new Map(reads.map((read) => [read.path, read]))
  return {text, usage, reads: [...uniqueReads.values()]}
}

// A provider that does not support a required tool call can still answer in
// text. A submit_answer call with empty arguments or an empty object does not
// hide a JSON answer in that text.
function answerText(reply: ChatReply): string {
  const submitted = reply.toolCalls.find(isSubmitAnswer)?.arguments ?? ''
  return isEmptyObjectText(submitted) && hasJsonObjectStart(reply.content)
    ? reply.content
    : submitted || reply.content
}

export function isEmptyObjectText(text: string): boolean {
  return /^\s*(\{\s*\})?\s*$/.test(text)
}

function answerNowRequest(messages: readonly ChatMessage[]): Omit<ChatRequest, 'model'> {
  return {
    messages: withAnswerNowNote(messages),
    tools: [SUBMIT_ANSWER_TOOL],
    toolChoice: 'required',
  }
}

// The reason tells an output cut at the token limit from a model that called
// tools when the tools were off. The error is not temporary, so a step retry
// does not bill each empty answer again.
function describeEmptyAnswer({toolCalls, finishReason, usage}: ChatReply): OpenRouterError {
  const reason =
    toolCalls.length > 0
      ? `tool calls after the tools were off: ${toolCalls.length}`
      : `finish reason ${finishReason ?? 'not given'}`
  return new OpenRouterError(
    `Empty answer: ${reason}, ${usage.completionTokens} output tokens`,
    false,
  )
}

function describeCutAnswer({usage}: ChatReply): OpenRouterError {
  return new OpenRouterError(
    `Answer cut at the output token limit: ${usage.completionTokens} output tokens`,
    false,
  )
}

// A user message after the tool results made a model write that message back
// as its JSON answer. The note goes at the end of the last message, which is a
// tool result, instead.
function withAnswerNowNote(messages: readonly ChatMessage[]): ChatMessage[] {
  return messages.map((message, index) =>
    index === messages.length - 1
      ? {...message, content: `${message.content}\n\n${ANSWER_NOW_NOTE}`}
      : message,
  )
}

function assistantMessage(reply: ChatReply): ChatMessage {
  return {
    role: 'assistant',
    content: reply.content,
    toolCalls: reply.toolCalls,
    ...(reply.reasoning ? {reasoning: reply.reasoning} : {}),
  }
}

function isSubmitAnswer(call: ToolCall): boolean {
  return call.name === SUBMIT_ANSWER_TOOL.name
}

function toFailure(error: unknown): {error: unknown} {
  return {error}
}

function fitToBudget(contents: readonly string[], budget: number): string[] {
  let remaining = budget
  return contents.map((content) => {
    const fitted =
      content.length <= remaining
        ? content
        : `${cutText(content, Math.max(0, remaining))}${CUT_NOTE}`
    remaining -= content.length
    return fitted
  })
}
