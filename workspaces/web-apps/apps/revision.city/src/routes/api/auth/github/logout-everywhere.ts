import {createFileRoute} from '@tanstack/react-router'
import {handleGitHubLogoutEverywhereRequest} from '@/diffs/lib/github-auth'

// Ends every session of the user, clears the session cookie, and returns to the
// settings page. POST only, so a link on another site cannot sign a visitor out.
// Runs in the worker.
export const Route = createFileRoute('/api/auth/github/logout-everywhere')({
  server: {
    handlers: {
      POST: ({request}) => handleGitHubLogoutEverywhereRequest(request),
    },
  },
})
