### feat(revision.city): add pick lists to the inbox filters

The `/inbox` filter bar gets four pick lists: Repository, Author, Assignee and Reason. Each one
takes several values, shows the number of pull requests beside each value, and shows how many values
are picked on its button. A pick list with no values is hidden. Values in one list widen the result,
and two lists narrow it. A picked value that a reload of the list removes stays in its list with 0
pull requests, so that the visitor can turn it off.
