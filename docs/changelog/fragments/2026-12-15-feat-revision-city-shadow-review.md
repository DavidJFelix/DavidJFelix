### feat(revision.city): add a shadow mode that reviews again through the harness

`REVIEW_ENGINE` has a third value, `shadow`, and production uses it. The tool loop reviews, posts,
and completes the check run as with `tool-loop`. Then the same chunk reviews run again through the
harness, in the steps `shadow review N of M`. Their result goes to the logs, and the summary comment
gets one line for the run with the findings, the failed chunk reviews, and the cost of the harness.
The harness posts no inline comments and does not change the check run. A shadow step returns a
result also when it fails, and a step that starts again after a time-out does not review again, so a
failure never fails the run and never pays twice. The shadow stops when the pull request gets a new
head or closes. The event `shadow chunk review` gives the numbers and findings of both engines for
each chunk review. The event `shadow review` gives the totals of both engines for the run and on how
many comment lines both engines report a finding. With `shadow` the probe does not run. The
development environment stays on `tool-loop`.
