import {createFileRoute} from '@tanstack/react-router'
import {handleReviewWebhook} from '@/reviews/lib/webhook'

// The GitHub App's webhook. A signed pull request event from an allowed
// repository can start a review (src/reviews/review-workflow.ts), and so can a
// Re-run click on a check of the app. `decideReviewRun` and `decideRerun` hold
// the trigger rules. A resolved or reopened thread of the app, or a click on
// the dismiss button of a failed check run, queues an instance of
// src/reviews/check-run-workflow.ts. Runs in the worker.
export const Route = createFileRoute('/api/github/webhook')({
  server: {
    handlers: {
      POST: async ({request}) => {
        // Dynamic import: `cloudflare:workers` only resolves in the workerd SSR
        // environment.
        const {env} = await import('cloudflare:workers')
        const hasAppKey = Boolean(
          process.env.GITHUB_APP_CLIENT_ID && process.env.GITHUB_APP_PRIVATE_KEY,
        )
        return handleReviewWebhook({
          request,
          secret: process.env.GITHUB_WEBHOOK_SECRET,
          workflow: env.REVIEW_WORKFLOW,
          checkRunWorkflow: hasAppKey ? env.CHECK_RUN_WORKFLOW : undefined,
        })
      },
    },
  },
})
