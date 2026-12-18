### fix(tooling): plan every app when a change mixes tooling and an app

`bin/plan-affected-apps.ts` planned every web app only when turbo marked no app affected. So a
change to repo-root tooling (`bin/` or a composite action) and to one app previewed and deployed
only that app. The other apps did not test the tooling change.

The planner now also reads the changed files of the range that turbo compares, with the git command
that turbo uses (`git diff-tree --merge-base`). If a file matches `SHARED_DEPLOY_TOOLING`, the
planner takes every app in the matrix, also when turbo marks an app affected. The list holds `bin/`,
the four composite actions, and the two workflows. A test keeps it equal to the workflow `paths`
that turbo does not track. If the planner cannot read the changed files (no usable base, or git
fails), it takes every app too, as turbo does when git fails. The log line gives the reason.
