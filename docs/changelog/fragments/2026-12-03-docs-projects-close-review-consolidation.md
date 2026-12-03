### docs(projects): close the Review Consolidation project after Warden's removal

The Review Consolidation project made Warden the one automated reviewer that posts to a PR. Warden
is now removed, and Revision City has that role, so the project is closed and
`docs/projects/review-consolidation/` is deleted.

What the project left in place: the "Code review" section of CONTRIBUTING.md, which says the PR
reviewer owns posted comments and the local `/code-review`, `/security-review`, and `/review` run
without `--comment`. It also left the `comment-review` skill in `.agents/skills/`, the first review
of this repository's own standards. What it did not finish: more skills for the repository's other
standards, a check of how `/review` overlaps with the automated reviewer, and a decision on
CodeRabbit.

The project index no longer lists the project, and the revision.city Reviews plan marks phase 3,
"Retire Warden", as done.
