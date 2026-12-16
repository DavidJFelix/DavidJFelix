### feat(revision.city): give added and deleted symbol changes a body hash

An added and a deleted symbol change of `/api/diffs/symbol-diff` now have `bodyHash`: the hash of
the tokens of the symbol without its name. White space and the name do not change it, and in
TypeScript the `export` keyword does not change it. So a function that moved to another file has the
same hash on its deleted change and on its added change, also when it got a new name on the way. The
engine reads one file at a time and reports such a move as a removal and a new symbol; the Semantic
Diff page uses the hash later to pair the two changes. A modified, renamed or moved change has no
hash, and the row for a group of overloads has none. Nothing on screen changes yet.
