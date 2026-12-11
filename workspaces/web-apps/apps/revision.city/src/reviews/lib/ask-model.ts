import {type CompletionUsage, OpenRouterError} from './openrouter'
import type {FileRead} from './repository-snapshot'
import {ReviewAgentError} from './review-agent'
import type {ReviewTools} from './review-tools'

export interface AskModelParams {
  model: string
  system: string
  prompt: string
  // Without tools, the model answers in one call.
  tools?: ReviewTools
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

export interface ReviewEngine {
  name: ReviewEngineName
  askModel: AskModel
}

// An error that is not temporary, such as a bad key or a review agent that
// gave up, happens again when the step tries again.
export function isRetryable(error: unknown): boolean {
  return !(error instanceof OpenRouterError || error instanceof ReviewAgentError) || error.temporary
}
