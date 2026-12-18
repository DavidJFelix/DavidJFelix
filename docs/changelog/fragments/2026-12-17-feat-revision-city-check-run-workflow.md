### feat(revision.city): add a Workflow for the thread sync and the dismissal of a check run

The production worker gets a second Workflow, `CheckRunWorkflow` (`revision-city-check-run`). One
instance does the GitHub work of one webhook delivery. That work is the check run sync after a
thread of the app is resolved or reopened, or the dismissal of a failed check run. It does the work
in a step with 3 retries and a timeout of 1 minute. It stores the run status when the webhook stores
it today, and it logs one `check run work` event, also when the work fails. Nothing creates an
instance yet: the webhook still does this work before it answers. The production deploy creates the
Workflow.
