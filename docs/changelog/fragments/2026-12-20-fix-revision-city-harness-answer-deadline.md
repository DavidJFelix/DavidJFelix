### fix(revision-city): answer before the time limit when a harness model call runs long

On 2026-12-19 two harness asks failed at their 5 minute limit (pull requests #1361 and #1367): the
forced answer call reasoned to 32,000 tokens for more than 300 s, and the answer call without
reasoning came too late. revision.city now sends `answerDeadlineMs`, one minute before its time
limit. At the deadline the harness ends the stream of the model call that runs as a cut reply and
closes the provider stream, so the answer call without reasoning follows. A model call that starts
after the deadline is the answer call at once. The harness answer and the `agent call` event get
`deadlineCut`. The harness also marks each tool call after the cut or from the answer call, so the
event has both marks on the time-limit and error path when such a tool call came. OpenRouter sends
the usage at the end of a stream, so the token counts and the cost of an ask with `deadlineCut`
leave out the cut call.
