### feat(revision.city): filter the inbox by requested reviewer

An inbox item now has the logins and the team combined slugs (`organization/team-slug`) that GitHub
asked to review the pull request. The filter bar has a "Reviewer" pick list for them, beside
"Assignee", with people and teams in one list. A pull request passes when one of its requested
reviewers is picked. `/api/inbox` gives empty lists for now, so the pick list does not show until
the endpoint reads the review requests from GitHub. GitHub takes a request away when that person or
team reviews, so the list holds only the reviewers who did not review yet. The page reads a missing
list as empty, because the page can be newer than the server.
