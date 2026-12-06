### fix(revision.city): drop "was" on a symbol whose only change is its occurrence number

A Symbols row no longer says "was parse#3" when the symbol kept its name and only its position among
same-name siblings moved, for example after an earlier overload or workflow step was deleted. The
row still says "was" when the name or the owner changed.
