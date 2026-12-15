### feat(harnesses): ask DeepSeek V4.1 Flash 1214 by default

The OpenCode harness now asks `deepseek/deepseek-v4.1-flash-1214`, the newest DeepSeek Flash on
OpenRouter, when a request names no model. The model list in the OpenCode package (2.4.5) does not
have this model, and OpenCode refuses a model that is not in its list. So the harness adds the model
to the OpenRouter provider in its OpenCode config, with the context and output limits that
OpenRouter gives. The smoke test fails without this entry.
