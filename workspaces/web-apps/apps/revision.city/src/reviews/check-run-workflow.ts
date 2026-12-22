import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
  type WorkflowStepConfig,
} from 'cloudflare:workers'
import {drizzle} from 'drizzle-orm/d1'
import * as z from 'zod'
import {runCheckRunWork} from './lib/check-run-work'
import {dismissCheckRun} from './lib/dismiss-check-run'
import {createGitHubRequest} from './lib/github-api'
import {createInstallationTokenSource} from './lib/github-app-auth'
import {syncCheckRunWithThreads} from './lib/resolved-threads'
import {createSqliteReviewRunStore} from './lib/review-run-store'
import type {CheckRunWorkParams} from './lib/webhook'
import {createRunStep} from './lib/workflow-step'

const checkRunWorkflowEnvSchema = z.object({
  DB: z.custom<D1Database>(
    (value) => typeof value === 'object' && value !== null,
    'DB must be a D1 binding',
  ),
  GITHUB_APP_CLIENT_ID: z.string().min(1),
  GITHUB_APP_PRIVATE_KEY: z.string().min(1),
})

// The work takes seconds. The retries let a step succeed after a short GitHub
// or D1 outage.
const STEP_CONFIG = {
  retries: {limit: 3, delay: '10 seconds', backoff: 'exponential'},
  timeout: '1 minute',
} satisfies WorkflowStepConfig

// One instance syncs a check run with its threads or dismisses a check run,
// for one webhook delivery (src/routes/api/github/webhook.ts).
export class CheckRunWorkflow extends WorkflowEntrypoint<Env, CheckRunWorkParams> {
  async run(event: Readonly<WorkflowEvent<CheckRunWorkParams>>, step: WorkflowStep): Promise<void> {
    const env = checkRunWorkflowEnvSchema.parse(this.env)
    const {payload} = event
    const request = createGitHubRequest({
      token: createInstallationTokenSource({
        clientId: env.GITHUB_APP_CLIENT_ID,
        privateKey: env.GITHUB_APP_PRIVATE_KEY,
        installationId: payload.installationId,
        repositoryId: payload.repositoryId,
      }),
    })
    await runCheckRunWork({
      work: payload,
      step: createRunStep({step, config: STEP_CONFIG}),
      syncCheckRun: ({owner, name, pullNumber}) =>
        syncCheckRunWithThreads({request, repository: {owner, name}, pullNumber}),
      dismissCheckRun: ({owner, name, checkRunId, login}) =>
        dismissCheckRun({request, repository: {owner, name}, checkRunId, clickedBy: login}),
      reviewRunStore: createSqliteReviewRunStore(drizzle(env.DB)),
    })
  }
}
