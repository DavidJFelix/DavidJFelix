### feat(revision.city): build the semantic diff page model

A new module turns the file diffs of a pull request and their symbol diffs into the parts of the
coming Semantic Diff page: a lead with counts, the public surface, moves and renames, the changes
inside files, the tests, docs and config, and the files that the page cannot analyze. Each file gets
a class from its path (code, test, docs or config), and only code files give symbol changes. Each
change to an exported symbol gets an effect on its callers (breaking, unknown, additive or
compatible) and a reason. The model holds values, not text, and nothing on screen changes yet.
