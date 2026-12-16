### feat(revision.city): give the requested reviewers of each pull request in the inbox

`/api/inbox` now fills the requested reviewer logins and team combined slugs of each pull request,
so the "Reviewer" pick list of the inbox shows and filters. After the searches, one GitHub GraphQL
request reads the pending review requests, with the token of the visitor, for only the pull requests
that the searches gave. The read runs at the same time as the read of the latest reviews. The
requested reviewers are an addition to the list: if the read fails, the inbox still answers with its
items, empty lists and a warning in the log.
