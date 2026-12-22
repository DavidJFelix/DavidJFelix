### fix(revision-city): answer after a harness model reply that stops empty

On 2026-12-20 a harness ask failed with "The review agent gave an empty answer": the provider ended
a model reply after 677 reasoning tokens with finish reason `stop`, no text and no tool call. The
harness started the answer call without reasoning only after a reply with finish reason `length`.
Now, for a request with an answer tool, the harness reads such an empty stop as a cut reply, so the
answer call follows. Text that is only white space counts as no text. This widens when the answer
call runs, and it adds no model call beyond that one answer call. An empty stop of the answer call
itself ends the request as `unanswered`, with a reason that names finish reason `stop` and the
output tokens. The harness answer, its tool calls and the `agent call` event get `emptyStopCut`.
