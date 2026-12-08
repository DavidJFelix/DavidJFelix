### feat(revision.city): show a change in overload order as one Symbols row

TypeScript and Python try overloads in source order and take the first match, so a change in that
order can change which overload a call uses. When the order or the set of overloads of one name
changes, the Symbols tab now shows one row for the group. The row lists the removed and added
overloads (a moved one as both), and each added overload names the kept overloads that it now comes
before. An overload edited in place keeps its own row, and in Java and C++, where order does not
choose the overload, a reorder still shows no row.
