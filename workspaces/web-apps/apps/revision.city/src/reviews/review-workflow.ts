import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
  type WorkflowStepConfig,
} from 'cloudflare:workers'
import {drizzle} from 'drizzle-orm/d1'
import * as z from 'zod'
import {REVIEW_ENGINE_SETTINGS} from './lib/ask-model'
import {createSqliteChunkReviewStore} from './lib/chunk-review-store'
import {createGitHubRequest} from './lib/github-api'
import {createInstallationTokenSource} from './lib/github-app-auth'
import {createOpenRouterChat} from './lib/openrouter'
import type {ReviewAgent} from './lib/review-agent'
import {createSqliteReviewRunStore} from './lib/review-run-store'
import {runReview} from './lib/run-review'
import {createSqliteSummaryCommentLock} from './lib/summary-comment-lock'
import type {CheckRunWorkParams, ReviewRunParams, WorkflowBinding} from './lib/webhook'
import {createRunStep} from './lib/workflow-step'

// The generated type of the binding does not have the methods of a class in
// another Worker.
interface ReviewAgentNamespace {
  getByName: (name: string) => ReviewAgent
}

const isObject = (value: unknown) => typeof value === 'object' && value !== null

// With the tool loop, one object answers the probes of all runs, so the
// sessions of the probes are in one database. With the harness or the shadow,
// each run has its own object.
const PROBE_AGENT_NAME = 'probe'

const reviewWorkflowEnvSchema = z.object({
  DB: z.custom<D1Database>(isObject, 'DB must be a D1 binding'),
  CHECK_RUN_WORKFLOW: z.custom<WorkflowBinding<CheckRunWorkParams>>(
    isObject,
    'CHECK_RUN_WORKFLOW must be a Workflow binding',
  ),
  REVIEW_AGENT: z
    .custom<ReviewAgentNamespace>(
      isObject,
      'REVIEW_AGENT must be a Durable Object namespace binding',
    )
    .optional(),
  GITHUB_APP_CLIENT_ID: z.string().min(1),
  GITHUB_APP_PRIVATE_KEY: z.string().min(1),
  OPENROUTER_API_KEY: z.string().min(1),
  REVIEW_MODEL: z.string().min(1),
  REVIEW_ENGINE: z.enum(REVIEW_ENGINE_SETTINGS),
})

// The retries let a step succeed after a short GitHub or OpenRouter outage. A
// review step asks the model several times, so it can take minutes.
const STEP_CONFIG = {
  retries: {limit: 3, delay: '30 seconds', backoff: 'exponential'},
  timeout: '15 minutes',
} satisfies WorkflowStepConfig

// One instance reviews one head of one pull request. The webhook route
// (src/routes/api/github/webhook.ts) starts the instances.
export class ReviewWorkflow extends WorkflowEntrypoint<Env, ReviewRunParams> {
  async run(event: Readonly<WorkflowEvent<ReviewRunParams>>, step: WorkflowStep): Promise<void> {
    const env = reviewWorkflowEnvSchema.parse(this.env)
    const {payload} = event
    const db = drizzle(env.DB)
    await runReview({
      ...payload,
      runId: event.instanceId,
      step: createRunStep({step, config: STEP_CONFIG}),
      request: createGitHubRequest({
        token: createInstallationTokenSource({
          clientId: env.GITHUB_APP_CLIENT_ID,
          privateKey: env.GITHUB_APP_PRIVATE_KEY,
          installationId: payload.installationId,
          repositoryId: payload.repositoryId,
        }),
      }),
      chat: createOpenRouterChat({apiKey: env.OPENROUTER_API_KEY}),
      store: createSqliteChunkReviewStore(db),
      summaryCommentLock: createSqliteSummaryCommentLock(db),
      reviewRunStore: createSqliteReviewRunStore(db),
      checkRunWorkflow: env.CHECK_RUN_WORKFLOW,
      model: env.REVIEW_MODEL,
      engine: env.REVIEW_ENGINE,
      reviewAgent: env.REVIEW_AGENT?.getByName(
        env.REVIEW_ENGINE === 'tool-loop' ? PROBE_AGENT_NAME : event.instanceId,
      ),
    })
  }
}
