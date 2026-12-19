### fix(revision.city): keep a thread sync going through a long GitHub outage

When a user resolves or reopens a Revision City thread, a Workflow instance syncs the check run with
the threads. The sync step tried 4 times in about 70 seconds and then stopped. If GitHub failed for
longer, the check run did not change until the next thread change or push. So it could stay green
with a reopened thread, and the pull request could merge with an open finding. It could also stay
red after every thread was resolved. The sync step now uses the `until-stale` retries of the failure
report: it tries again for 15 days, at most an hour apart. So the check run agrees with the threads
soon after GitHub answers again. A TLA-ts model check found the gap on 2026-12-18.
