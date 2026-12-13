### feat(revision.city): build the semantic diff narrative from symbol diffs

A new module turns the symbol diffs of a diff into the narrative that the coming Semantic Diff tab
will show. The narrative puts the exported changes first, then the symbols that were only renamed or
only moved, the other symbol changes, the new and deleted files, and the files with no symbol
changes. An added or deleted symbol inside another one folds into the entry of the outer symbol. It
returns facts and counts, not text, and nothing on screen changes yet.
