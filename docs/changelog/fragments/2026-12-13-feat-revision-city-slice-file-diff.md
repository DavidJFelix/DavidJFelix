### feat(revision.city): cut a file diff down to the lines of a symbol

A new module, `src/semantic-diff/lib/slice-file-diff.ts`, cuts a file diff down to the rows of one
symbol change, or down to the rows outside every symbol change. The kept rows keep their true old
and new line numbers. A later change uses it to show a small diff for each symbol change in the
Semantic Diff tab. Nothing on screen changes yet.
