### feat(harness-opencode): take the model in the request and drop the prompt string

`ReviewAgent.ask` now takes only a request. The prompt string is gone, because revision.city has
sent only requests since its probe got the read tools. A request can name an OpenRouter model in
`model`, and that model answers it. Without `model`, DeepSeek V4.1 Flash answers, as before. The
`model` of the answer is the model that answered. A model that is not in the model list of OpenCode
ends the request with no model call, and the reason of the answer names the model. The reason of a
failed request is now the error of OpenCode also when the run failed before its first model call.

`tools`, `runTool` and `maxSteps` are now optional. A request without tools gets no tool. The
harness refuses a request that has tools but no `runTool`.

A review run will send many requests to one object at the same time. A measurement before this
change sent 30 requests with the three read tools to one object at the same time, each with one tool
call and then an answer, through a model server that waits 2 seconds for each call. All 30 answered,
each callback got only the tool call of its own request, and all 30 first model calls were open at
the same time. The 30 requests took 7.2 seconds; one request alone took 5.3 seconds.

The smoke test now also sends a request without tools, a request with another model, a request with
a model that OpenCode does not have, and 10 requests with the three read tools at the same time. It
fails if the model server does not have the first model calls of all 10 requests open at the same
time.
