### chore(tooling): close gaps in the local quality checks

djf.io's prose check (`bin/check-prose.ts`: no em-dashes and no curly quotes in blog content) ran
only as the mise task `lint:prose`, and no workflow ran it. It is now part of the app's `lint`
script, so turbo and the `ci-web-apps` workflow run it. A draft with an em-dash now fails
`bun run lint`. The app's `check` task drops its separate `lint:prose` step, because `lint` runs the
prose check now.

`mise run check:all` is a new task that checks the whole repository in one command. It runs the
workspace check (`mise run check`), every harness check, and the repo-root, Markdown, spelling, and
Rust checks. Each harness keeps its own install root, so turbo does not reach it. The new
`check:harness:opencode` task installs the harness and runs the steps of `ci-harnesses.yml`. The
web-app smoke, the e2e suites, the battleground build, and the workflow linters stay separate. The
spell check now skips `.parcel-cache`, the build cache of the joy-of-react projects: a build leaves
the cache on disk, and a later spell check failed on words in it.

The alchemy-state-viewer `format` script does not run `biome format .`, but nothing goes unchecked:
the app's `lint` script runs `biome check .`, which already fails on a badly formatted `.svelte`
file. So its scripts do not change.
