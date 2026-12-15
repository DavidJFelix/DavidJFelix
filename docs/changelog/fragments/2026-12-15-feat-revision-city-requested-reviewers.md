### feat(revision.city): read the requested reviewers of pull requests

A new module reads the people and teams that GitHub asked to review each pull request and that did
not review yet. It reads at most 100 pull requests in one GitHub GraphQL request, with the token of
the visitor. Nothing calls it yet: a later change adds the requested reviewers to the inbox
endpoint, so that the inbox can filter by them.
