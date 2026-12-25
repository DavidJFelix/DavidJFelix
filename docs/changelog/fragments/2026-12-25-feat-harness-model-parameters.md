### feat(harness): show the model its own schema of a caller tool

A caller tool can now have `modelParameters` beside `parameters`. The model sees `modelParameters`,
and OpenCode still checks the arguments of each call against `parameters`. The two views differ on
purpose. OpenCode refuses a call whose arguments do not match its schema, and the model then answers
a second time. revision.city repairs about 10 % of the harness answers today. A strict schema in
OpenCode would turn each of them into a second answer. With the two views, the model sees the one
answer shape that the instructions ask for. The parser still takes every form that it takes now. The
harness puts `modelParameters` into the request body of each model call. A smoke case fails when the
swap is lost, or when OpenCode checks the schema that the model sees.
