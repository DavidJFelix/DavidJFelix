### fix(revision.city): ask again when submit_answer has no answer

A chunk review no longer fails when the model calls `submit_answer` with empty arguments or `{}` and
writes no JSON answer in its text. The tool loop answers that call with a note, turns the other
tools off, and asks once more for the answer. A second empty answer still fails the chunk review as
before. In the 14 days to 2026-12-08, 3 of 3,199 `submit_answer` calls had no answer. One of them
failed the Revision City check on PR #1229 after the model had chosen a finding.
