### fix(revision.city): read the answer from a submit_answer call written as text

A model can write its `submit_answer` call as text in place of its answer, such as
`{"arguments": "{\"findings\": []}"}`. Two chunk reviews failed this way on 2026-12-15 with DeepSeek
V4.1 Flash 1214. A chunk review now reads the arguments of such a call as the answer, for the review
and for the checks of its findings, with each engine. The call is an object with only the key
`arguments`, or an object with the name `submit_answer` and an `arguments` key. The arguments can be
JSON text or an object. The call must be the only JSON object of the text. A call to another tool
written as text still fails the chunk review with the same reason as before.
