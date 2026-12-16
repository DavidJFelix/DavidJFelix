### feat(revision.city): pair the symbols that moved to another file

The engine reads one file at a time. So a function that moved to another file is a deleted change in
one symbol diff and an added change in another. The new pure function `pairCrossFileMoves` reads the
symbol diffs of all files and pairs such two changes by their kind and body hash. A change inside a
symbol that moved moves with it. Changes with the same name pair first. A symbol with a new name
pairs only when it is the only candidate left on each side and spans 3 lines or more. Two changes of
one file never pair. A change with two possible partners stays unpaired, so four copies of a helper
that become one shared helper are not a move. Nothing on screen changes yet: the Semantic Diff page
uses the pairs in a later PR.
