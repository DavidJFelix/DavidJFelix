### fix(revision.city): take the harness answer from a submit_answer call

A review through the harness takes its answer from a `submit_answer` call, as the tool loop does.
The caller sends this tool with every request and keeps the first call that has an answer. A call
with empty arguments gets a tool result that asks for the answer again. The final text is the answer
only when no call had one and the text has a JSON object. After 10 tool calls or 48,000 characters
of tool output, a read tool call does not run, and its result tells the model to submit what it has.
The step limit of 15 is only a backstop. The `agent call` event gives the answer source (`submit`,
`text`, or `none`), the count of empty submits, and whether a budget ended the review. An ask
without an answer has the outcome `unanswered`, with the first 200 characters of its final text. The
system prompt of a harness review now ends as the prompt of the tool loop does. Production still
uses `tool-loop`.
