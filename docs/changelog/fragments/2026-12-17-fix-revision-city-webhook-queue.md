### fix(revision.city): run thread syncs and dismissals in a Workflow, not in the webhook answer

The GitHub webhook did the GitHub work of two deliveries before it answered: the check run sync
after a thread of the app was resolved or reopened, and the dismissal of a failed check run. Now the
webhook checks the signature, decides as before, creates one `CheckRunWorkflow` instance for the
delivery and answers 202 with `queued`. A second delivery with the same id answers `duplicate`. The
instance id is the kind of work and the `X-GitHub-Delivery` id, or a SHA-256 of the body when the
delivery has no id. GitHub no longer sees a 500 for failed work, so the `check run work` event and
the failed instance are the only signs. The dev worker has no Workflow binding, so its webhook
answers 503 as before.
