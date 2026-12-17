### feat(revision.city): show a symbol that moved to another file as one row

On the Semantic Diff page, a symbol that a diff deletes from one file and adds to another file with
the same body hash is now one row that names both files, not a removal and a new symbol. When the
old file exported the symbol, the row is Unknown, because code that imports it from the old file
must change unless that file still exports it. A symbol that only the new file exports is Additive.
Any other move is in "Moves and renames". The row says that nothing in the symbol changed apart from
white space and comments, and from the name when it changed. Folding the symbols inside other
symbols no longer takes time that grows with the square of the change count.
