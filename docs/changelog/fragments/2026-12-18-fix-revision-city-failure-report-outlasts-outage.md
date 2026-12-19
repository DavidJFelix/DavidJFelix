### fix(revision.city): report a failed review after a long GitHub outage

When a review failed, the step that marks its check run as failed got four attempts, as every other
step does: about 3.5 minutes. A GitHub outage longer than that left the check run in progress until
GitHub marked it stale 14 days later. No other code completes a check run that is in progress, and
GitHub shows no Re-run button on it. The failure report now tries again for 15 days. It waits 30
seconds after the first failed attempt, then twice as long each time, at most an hour. So the check
run fails soon after GitHub answers again, and the report never stops before GitHub ends the check
run. A step can now ask for these retries with `{retries: 'until-stale'}`.
