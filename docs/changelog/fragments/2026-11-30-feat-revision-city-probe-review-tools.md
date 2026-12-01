### feat(revision.city): send the review tools through the review agent probe

The probe of the review agent now sends a request in place of a prompt string. The request has the
three read tools of the reviews: `read_file`, `list_directory`, and `read_definition`. It also has a
short system prompt and a limit of three model calls. The prompt tells the model to list the root
directory one time and to reply with the number of entries. For each tool call, the harness calls
back to revision.city, and the tool reads the head commit of the run there. The harness gets only
the content of the tool result.

The `review agent probe` event has a new field, `toolCalls`. The probe and the chunk reviews share
one load of the head commit's tree. The probe still runs at the same time as the review, it never
fails the review, and the review does not use its answer.
