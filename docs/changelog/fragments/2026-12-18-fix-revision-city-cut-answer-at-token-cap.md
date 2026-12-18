### fix(revision.city): ask for the answer without reasoning when a reply reaches the token cap

The tool loop asks once more for the answer, with reasoning off, when its last reply is cut at the
output token cap. It saw a cut only in the finish reason `length`. On PR 1330 a reply used all
32,000 output tokens, and its `submit_answer` call stopped after 72 characters. But the provider
gave the finish reason `tool_calls`, so the call without reasoning did not run, and the chunk review
failed. Now a reply that reaches the cap also counts as cut, whatever its finish reason. In the 7
days before, 1 of 42 replies at the cap had this finish reason.
