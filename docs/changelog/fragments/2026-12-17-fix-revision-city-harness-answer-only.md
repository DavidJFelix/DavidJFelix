### fix(revision.city): make the harness model answer once the read budget is used up

A review through the harness told the model to submit its answer once the read budget was used up,
but the read tools stayed in the model call. On PR 1320 the model read on three more times and the
chunk review failed with no answer. The tool loop has no such gap: its next model call has only
`submit_answer` and a tool choice that makes the model call it. Now the harness does the same. A
tool result can name `onlyTool`. From the next model call on, the harness's `context` hook keeps
only that tool, and its `http.request` hook sets `tool_choice: "required"` in the request body,
because the OpenRouter body drops a tool choice from the hook options. OpenCode's own `"none"` at
its step limit stays. revision.city names `submit_answer` on the result of the last read that the
budget allows, on the read that the output budget cut, and on each refused read, and the notes say
that the other tools are off. This is the same turn, not a second attempt. The refused-step count
stays as the backstop. The `agent call` event gets `answerOnly`, and `endedBy` gets
`answer-only-ignored` for a model that ended the turn with no answer after that. Production runs the
harness only in shadow mode, so this changes the shadow's results and not the posted review.
