### feat(revision.city): give symbol changes their declaration text

A symbol change of `/api/diffs/symbol-diff` now has `oldDeclaration` and `newDeclaration`: the text
of the symbol from its start to its body in the old and the new revision, such as the decorators,
name, parameters and return type of a function. Each run of white space counts as one space, and
white space just inside a bracket does not count. One rule finds the body in every language. A field
is absent when its revision does not have the symbol, when the symbol has no body, and when the text
is over 500 characters. A row for a group of overloads has neither field. The Semantic Diff page
uses the fields later to show a function before and after, and to tell when callers do not need to
change. Nothing on screen changes yet.
