### fix(tooling): tell the merged PR when its harness deploy fails

A failed deploy of a harness Worker on main kept the old harness live, and the only sign was a red
check on the main commit. Three deploys failed this way from 2026-12-15 to 2026-12-18, and nobody
saw them. When the deploy job of `cd-deploy-harnesses.yml` fails, the job now runs
`bin/comment-deploy-failure.ts`. The script finds the pull request that merged the commit and posts
a comment there. The comment mentions the repository owner, names the harness and the commit, and
links the job log. The job and the run on main stay red.
