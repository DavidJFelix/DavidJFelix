import {createFileRoute} from '@tanstack/react-router'
import {drizzle} from 'drizzle-orm/d1'
import {isNullish} from '@/diffs/lib/nullish'
import {handleInboxListRequest} from '@/inbox/lib/inbox-list'
import {createSqliteReviewRunStore} from '@/reviews/lib/review-run-store'

// Lists the open pull requests of the signed-in visitor for the inbox, each one time with all its
// reasons and the latest Revision City review. GitHub auth comes from the session cookie, never
// from the client request. The dev worker and the previews have no `DB`, so they list no reviews.
// Runs in the worker.
export const Route = createFileRoute('/api/inbox')({
  server: {
    handlers: {
      GET: async ({request}) => {
        // Dynamic import: `cloudflare:workers` only resolves in the workerd SSR
        // environment.
        const {env} = await import('cloudflare:workers')
        return handleInboxListRequest(
          request,
          isNullish(env.DB) ? {} : {reviewRunStore: createSqliteReviewRunStore(drizzle(env.DB))},
        )
      },
    },
  },
})
