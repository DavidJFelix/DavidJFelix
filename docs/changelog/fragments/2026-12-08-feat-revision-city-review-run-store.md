### feat(revision.city): add a store for review runs

A new D1 table, `review_runs`, and its store keep one row for each review run that creates a check
run: the pull request, the head, the check run, the status, the count of reported findings, their
highest severity, and the start and finish times. The store starts a run, finishes it with the
status of its check run, sets the status of the run that owns a check run, and lists the latest run
of each pull request that is not superseded, in queries that stay in the D1 limit of 100 bound
parameters. Nothing writes or reads the table yet: the review run writes its row in the next change,
and the inbox reads the table after that. The production deploy applies the migration.
