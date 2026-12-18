### fix(revision.city): ask the harness model for the answer without reasoning after a cut reply

On PR 1330 the shadow harness failed three correctness chunk reviews. In each, the provider cut a
reply that had only reasoning. Two requests ended at the cut, and one reached the five-minute limit.
After a cut, the tool loop asks once more for the answer without reasoning. Now the harness does the
same. A request can name `answerTool`. After a cut reply, the next model call is the one answer
call: reasoning effort `none`, only that tool, and `tool_choice: "required"`. Its note takes the
place of OpenCode's message that asks the model to go on. A cut inside a call of the answer tool
also starts the answer call. OpenCode gives that call an error that names the length stop. A cut
answer call, or an answer call that does not end the turn, ends the request. The reason now gives
the output tokens of the cut, because one of the three replies stopped at 15,847 tokens, below the
cap. Cut JSON for the answer tool at finish reason `tool_calls` still gets OpenCode's full model
call. The hook cannot tell that call from a call with bad JSON. revision.city sends `submit_answer`
with its answer-now note, and the `agent call` event gets `answerCallWithoutReasoning`. Production
runs the harness only in shadow mode, so this changes the shadow's results and not the posted
review.
