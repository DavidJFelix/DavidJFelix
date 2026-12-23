### fix(revision-city): read an answer that the model put under a key of its own

Sometimes a review model sent its whole answer as JSON text under one key that the answer does not
have, such as `{"input":"{\"findings\": []}"}`. The model call succeeded, but the chunk review
failed because the answer did not parse. Since 2026-12-21 17:28Z this happened in 4 of 2,519 harness
asks (keys `input` and `payload`) and 3 times on the tool loop (keys `false` and `input`). Now such
an answer is read when the object has exactly one key, that key is not a field of the answer, and
the inner value passes the same check as a direct answer. This applies to both engines, for chunk
answers and for the check of a finding. Nothing else is unwrapped: an empty inner value, two keys, a
field of the answer, or an inner value that is not an answer still fail. A chunk answer that was
unwrapped writes an `answer unwrapped` event, and a finding check writes the key in its
`finding check` event as `answerWrapperKey`. The `finding check` event now also names the engine.
