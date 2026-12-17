### fix(revision.city): end the harness turn at the third step with a refused read

A review through the harness ended its turn at the third read that the tool budget refused. One
model call can make several tool calls, so on PR 1319 the turn ended after one ignored note: one
model call had one refused read, and the next had two. Now the turn ends at the third model call
with a refused read, after the model ignored two notes. The same rule holds for `submit_answer`
calls with no answer. The harness now sends `step`, the number of the model call, with each tool
call. A tool call without it counts as its own step, so the harness and revision.city can deploy in
any order. The `agent call` event gets `refusedSteps`. The step limit stays 16. The harness smoke
test checks that two tool calls of one model call carry the same step. Production runs the harness
only in shadow mode, so this changes the shadow's results and not the posted review.
