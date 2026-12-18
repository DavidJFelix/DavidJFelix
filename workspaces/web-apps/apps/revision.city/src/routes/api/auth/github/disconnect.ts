import {createFileRoute} from '@tanstack/react-router'
import {handleGitHubDisconnectRequest} from '@/diffs/lib/github-auth'

// Revokes the GitHub token, ends every session of the user, clears the session
// cookie, and returns to the referring diffs page. POST only, so a link on
// another site cannot disconnect a visitor. Runs in the worker.
export const Route = createFileRoute('/api/auth/github/disconnect')({
  server: {
    handlers: {
      POST: ({request}) => handleGitHubDisconnectRequest(request),
    },
  },
})
