### refactor(revision.city): remove the old pull request list endpoint

The `/inbox` page reads `/api/inbox` since the last change, so nothing calls
`/api/diffs/pull-requests` now. This change deletes that route, its handler, the code that grouped
each pull request under its first group, and the client hook `usePullRequestGroups`. The search
tests that still prove the group searches (watched repositories, app installations, 422 and rate
limit answers) now run against `searchPullRequestGroups`. The search item type holds the assignees
directly, because no client reads a summary without them.
