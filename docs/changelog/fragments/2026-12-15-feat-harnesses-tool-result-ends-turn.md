### feat(harnesses): let a tool result end the turn

A caller of the OpenCode harness can now end a request from its tool callback: a tool result with
`endTurn: true` goes to OpenCode as the tool result, and then the harness makes no more model calls
for the request. The answer is `done` with the reason "ended by the caller" and has the usage of the
model calls that ran. A rejected callback still ends the request as a failure (`unanswered`).
revision.city can use this to stop a review at its answer or at its tool budget, so that OpenCode's
last step at the step limit does not run. The smoke test has a request whose tool result ends the
turn after one model call.
