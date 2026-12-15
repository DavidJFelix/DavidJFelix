### docs(repo): tell agents to reply to and resolve the Revision City findings they address

CONTRIBUTING.md has a new "Answering Revision City findings" section. AGENTS.md has a hard rule that
links to it. An agent fixes only the findings that the PR owner picks, in one push, because each
push starts a paid review.

After the push, the agent replies in the review thread of each finding that it addressed and then
resolves the thread. The reply gives the fix commit, or the reason when the PR owner chose to leave
the finding. Resolved threads can turn the `Revision City` check green. So an agent resolves the
thread of a finding that is not fixed only when the PR owner chose to leave it.
