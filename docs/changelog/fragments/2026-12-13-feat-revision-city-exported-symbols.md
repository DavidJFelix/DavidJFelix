### feat(revision.city): mark exported symbols in the symbol diff

Each symbol change from `/api/diffs/symbol-diff` now says if code in another file can name the
symbol, in the old or the new revision (`isExported`). TypeScript and JavaScript (`export`, export
lists, `module.exports`) and Go (a name that starts with an upper case letter) have a rule; other
languages give no mark yet. Nothing on screen changes; the Semantic Diff view will put exported code
that changed first.
