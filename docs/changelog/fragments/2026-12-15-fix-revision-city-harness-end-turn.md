### fix(revision.city): end the harness turn at the answer and at the budget

A review through the harness now ends the turn from the tool result, with the `endTurn` flag of the
harness. The turn ends at the `submit_answer` call with the answer, so the model call after the
answer is gone. It also ends at the third read that a budget refuses and at the third
`submit_answer` call with no answer, and that ask is a failed chunk review. So a turn never gets to
OpenCode's last step, which takes the tools away and gave most of the failed answers of the first
reviews. The step limit is 16, one step after the most steps that the tool results allow. The
`agent call` event gets `endedBy`: `answer`, `budget`, `empty-submits`, `end-ignored` (the harness
did not end the turn at `endTurn`), `time-limit`, `model` (the model ended its turn with text),
`harness` (the harness answered with no answer, for example at its output cap), or `error`.
Production runs the harness only in shadow mode, so this changes the shadow's results and not the
posted review.
