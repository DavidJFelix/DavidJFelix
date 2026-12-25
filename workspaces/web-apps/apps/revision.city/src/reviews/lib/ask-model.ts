import * as z from 'zod'
import {type CompletionUsage, matchTopLevelJson, OpenRouterError} from './openrouter'
import type {FileRead} from './repository-snapshot'
import {ReviewAgentError} from './review-agent'
import type {ReviewTools} from './review-tools'
import {SUBMIT_ANSWER_TOOL} from './tool-loop'

// Plain JSON Schema with the keywords of the read tools only, so that each
// provider takes it.
export type AnswerShape =
  | {
      readonly type: 'object'
      readonly properties: Readonly<Record<string, AnswerShape>>
      readonly required: readonly string[]
    }
  | {readonly type: 'array'; readonly items: AnswerShape}
  | {readonly type: 'string'; readonly enum?: readonly string[]}
  | {readonly type: 'integer' | 'boolean'}

export interface AskModelParams {
  model: string
  system: string
  prompt: string
  // Without tools, the model answers in one call.
  tools?: ReviewTools
  // The one answer form that the instructions ask for. Only the harness shows
  // it to the model; the tool loop keeps the open schema as the control.
  answerShape?: AnswerShape
  // Fields that tell which review asked. Only the logs use them; they are not
  // sent to the model.
  eventFields?: Readonly<Record<string, string | number | boolean>>
}

interface ModelAnswer {
  text: string
  usage: CompletionUsage
  // Every path that a tool looked up, once per path.
  reads: FileRead[]
}

// The usage counts each model call before the failure, because the provider
// bills them.
interface ModelFailure {
  error: unknown
  usage: CompletionUsage
}

export type AskModelResult = ModelAnswer | ModelFailure

export type AskModel = (params: AskModelParams) => Promise<AskModelResult>

export const REVIEW_ENGINE_NAMES = ['tool-loop', 'harness'] as const

export type ReviewEngineName = (typeof REVIEW_ENGINE_NAMES)[number]

// The values of the REVIEW_ENGINE setting. With `shadow`, the tool loop reviews
// and posts, and then the harness reviews the same chunks and posts nothing.
export const REVIEW_ENGINE_SETTINGS = [...REVIEW_ENGINE_NAMES, 'shadow'] as const

export type ReviewEngineSetting = (typeof REVIEW_ENGINE_SETTINGS)[number]

export interface ReviewEngine {
  name: ReviewEngineName
  askModel: AskModel
}

// An error that is not temporary, such as a bad key or a review agent that
// gave up, happens again when the step tries again.
export function isRetryable(error: unknown): boolean {
  return !(error instanceof OpenRouterError || error instanceof ReviewAgentError) || error.temporary
}

const jsonObjectSchema = z.record(z.string(), z.json())

const callArgumentsSchema = z
  .union([z.string(), jsonObjectSchema])
  .transform((value) => (typeof value === 'string' ? value : JSON.stringify(value)))

// The other keys of a tool call, such as `type` or `id`, can come with the name.
const submitCallTextSchema = z
  .union([
    z.strictObject({arguments: callArgumentsSchema}),
    z.looseObject({name: z.literal(SUBMIT_ANSWER_TOOL.name), arguments: callArgumentsSchema}),
  ])
  .transform((call) => call.arguments)

// A text with other JSON objects can quote a call, so only a call that is the
// one JSON object of the text gives its arguments.
function unwrapSubmitCallText(text: string): string {
  const calls = matchTopLevelJson(text, submitCallTextSchema)
  return calls.length === 1 && matchTopLevelJson(text, jsonObjectSchema).length === 1
    ? calls[0]
    : text
}

const oneKeyObjectSchema = z
  .record(z.string(), z.union([z.string(), jsonObjectSchema]))
  .refine((object) => Object.keys(object).length === 1, {
    error: 'The object does not have exactly one key',
  })

export interface WrappedAnswer {
  key: string
  text: string
}

export interface ReadWrappedAnswerParams {
  text: string
  // The keys that an answer can have. An object whose one key is one of them is not a wrapper.
  answerKeys: ReadonlySet<string>
}

// A model can send its whole answer as JSON text under one key of its own, such
// as {"input": "{\"findings\": []}"}. The caller checks the inner text as it
// checks a direct answer, and uses it only when that check passes.
export function readWrappedAnswer({
  text,
  answerKeys,
}: ReadWrappedAnswerParams): WrappedAnswer | undefined {
  const [wrapper] = matchTopLevelJson(text, oneKeyObjectSchema)
  const [entry] = wrapper === undefined ? [] : Object.entries(wrapper)
  if (
    entry === undefined ||
    answerKeys.has(entry[0]) ||
    matchTopLevelJson(text, jsonObjectSchema).length !== 1
  ) {
    return undefined
  }
  const [key, value] = entry
  return {key, text: typeof value === 'string' ? value : JSON.stringify(value)}
}

// A model can write its submit_answer call as text in place of its answer. The
// answer is then the arguments of that call. A call to another tool stays as it
// is, so the parser of the answer reports it.
export function withSubmitCallTextUnwrapped(askModel: AskModel): AskModel {
  return async (params) => {
    const result = await askModel(params)
    return 'error' in result ? result : {...result, text: unwrapSubmitCallText(result.text)}
  }
}
