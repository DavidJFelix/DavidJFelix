### fix(f311x): let the deploy planner decide when f311x deploys and previews

The f311x deploy and preview workflows started from a hand-written list of paths: the app, the theme
package, the workflow file, and two Playwright files for the preview. The list did not have
`packages/og` or `packages/tsconfig`, which f311x also uses. So a change to only those packages, or
a `bun.lock` update for f311x, started no f311x preview and no deploy.

Each f311x workflow now has a plan job that runs `bin/plan-affected-apps.ts` with the rules of the
web-apps matrix. The plan takes f311x when turbo reports f311x (the app, a package that it uses, or
its lockfile entries), when shared deploy tooling changes, when turbo reports no app, or when git
cannot list the changed files. A change to an f311x workflow plans f311x and no other app. The
`paths` filter is now only a coarse gate, so no list of f311x dependencies is necessary. It has the
entries of the matching web-apps workflow, with the f311x workflow in place of the web-apps one. It
also has the lint and format configs, because turbo marks every app affected when they change. A
manual run of the deploy always deploys. The teardown runs on every PR close that passes the filter,
because a later push can take f311x out of the plan after its stage exists.
