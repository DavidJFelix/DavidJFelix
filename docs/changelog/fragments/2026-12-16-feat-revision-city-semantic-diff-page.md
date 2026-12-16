### feat(revision.city): show the semantic diff page

The Semantic Diff tab now shows the page instead of the plain list of symbol changes. A lead counts
the files, the changes to the public surface by effect, and the changed lines. Five parts follow it:
Public surface, Moves and renames, Inside files, Tests, docs and config, and Not analyzed. Each
change to an exported symbol has an effect badge and a sentence that gives the reason. A changed
declaration shows its text before and after. Groups of additive or compatible changes with more than
eight rows start closed. A click on a row opens the Full Diff at that code. The tab is still behind
the `semantic-diff-tab` flag.
