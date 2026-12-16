### feat(revision.city): report a symbol that gained or lost its export

A symbol change of `/api/diffs/symbol-diff` now has `exportChange`, `gained` or `lost`, when the
symbol is exported in one revision and not in the other. Before, a TypeScript or JavaScript function
that only gained or lost `export`, or a name that entered or left an `export {...}` list, gave no
change at all, because the keyword is outside the code of the symbol. Such a symbol now has a
modified change. When a class gains or loses its export, only the class gets that change, not each
of its members; a member that changed for another reason keeps its change, with the field. A group
of TypeScript overloads that only gained or lost its export has one row. In the Symbols tab, each
row with the field says "now exported" or "no longer exported".
