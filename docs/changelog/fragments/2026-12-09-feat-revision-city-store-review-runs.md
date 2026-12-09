### feat(revision.city): store each review run in the database

Each review run that creates a check run now writes its row in the `review_runs` table: after it
creates the check run, the row is in progress, and when it completes the check run, the row gets the
same status (superseded, passed, failed or failed-resolvable), the count of reported findings and
their highest severity. Each write is a durable step, and a failed write only logs a warning, so the
table never changes a review. Nothing reads the table yet; the inbox reads it in a later change.
