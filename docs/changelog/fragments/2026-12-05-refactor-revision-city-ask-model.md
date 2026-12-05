### refactor(revision.city): put the model calls of a review behind one function

A chunk review and a check of a finding now ask the model through one function type, `AskModel`. It
takes the model, the system prompt, the prompt, and the review tools when the review has them. It
gives the answer text, the usage, and the paths that the tools read, or an error and the usage. The
tool loop is now one maker of this function: `createToolLoop` takes the OpenRouter chat and gives an
`AskModel`. The Workflow makes one for each review step, where it adds the `model call` events to
the chat.

Nothing that a review sends or posts changes. A test keeps the keys of saved chunk reviews equal to
the keys before this change, so the saved reviews in D1 stay valid. This is the first part of step 4
of the harness reviewer: a second maker of `AskModel` will ask the `ReviewAgent` of the harness.
