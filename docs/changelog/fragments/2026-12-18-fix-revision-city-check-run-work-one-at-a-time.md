### fix(revision.city): run the thread syncs and the dismissals of check runs one at a time

A TLA-ts model check found three races on the Revision City check run. Each thread sync reads the
check run, counts the open threads, reads the check run again, and then writes it. Two syncs, or a
sync and a dismissal, could write the same check run in the wrong order. Then the check passed with
an open finding thread, stayed red after every thread was resolved, or replaced a dismissal with a
"Resolved" title. GitHub has no conditional write of a check run, so the fix runs this work one at a
time.

The `CheckRunWorkflow` Workflow now has a Cloudflare concurrency limit of 1. One instance runs at a
time, and the others wait in a queue. An instance that waits to retry a step frees its place. The
review no longer syncs its own check run: it queues the sync as one more `CheckRunWorkflow`
instance, which also stores the new status of the review run.
