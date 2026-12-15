### fix(harnesses): cap the output and the reasoning of a review model call

The model calls of the OpenCode harness now have the caps that the tool loop of revision.city sends:
32,000 output tokens, reasoning effort `medium`, temperature 1 and top_p 0.95. Before, OpenCode
asked for 256,000 output tokens with no reasoning effort, and on 2026-12-13 two asks of the first
harness reviews passed their 5 minute limit with model calls of 72,382 and 57,935 output tokens.
When the cap cuts a reply without a tool call, the request now ends with a reason that names the
cap. Before, OpenCode asked the model to go on up to two more times. The smoke test checks the four
values on each model call, and that a cut reply ends the request after one model call.
