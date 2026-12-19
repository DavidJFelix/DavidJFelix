### refactor(tooling): one Playwright setup step for every workflow

`setup-playwright` takes the app directory as its `working-directory` input, so it no longer needs
the job's working directory in the app. The preview action calls it instead of a copy of its steps.
The two CI jobs that set an app as their working directory only for this step no longer do. The
cache keys of the browsers and the system packages did not change.
