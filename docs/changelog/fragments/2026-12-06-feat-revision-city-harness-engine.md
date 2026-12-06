### feat(revision.city): review through the harness behind a setting that starts off

A second maker of `AskModel` asks the `ReviewAgent` of the harness Worker. The new setting
`REVIEW_ENGINE` selects the maker: `tool-loop` (the value in each environment) or `harness`. With
`harness`, the chunk reviews and the checks of findings of a review run ask one `ReviewAgent`, which
has the name of the Workflow instance, and the probe does not run. Without the `REVIEW_AGENT`
binding, a run with `harness` fails, and the check run tells why.

The request sends the model, the system prompt, the prompt, the three read tools, and a callback
that runs each tool call in revision.city. The callback keeps the limits of the tool loop: the
number of tool calls and the length of tool output. It also records the paths that the tools read. A
failed call to the agent makes the step try again. An answer that is missing, has the wrong shape,
or comes after 5 minutes is final. Each ask logs one `agent call` event with the outcome, the time,
the tool calls, the tokens, and the cost.

The system prompt of the harness ends with an instruction to send the JSON answer as the last
message, because the harness has no `submit_answer` tool. A saved chunk review of the harness has
the engine name in its key, so it does not answer for the tool loop. The keys of the tool loop did
not change. This is step 4 of the harness reviewer.
