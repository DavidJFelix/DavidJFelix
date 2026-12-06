### feat(revision.city): read the inbox from its own endpoint

The `/inbox` page now loads `/api/inbox` instead of the grouped pull request list. A pull request
that waits for the review of the visitor is in the inbox with the "Review requested" reason, a row
shows every reason that puts it there, and the Assignee pick list shows because the items now have
their assignees. The hook drops an item that does not agree with the inbox item shape and keeps the
reload rules of the old list. The preview and production smoke tests now also open `/inbox`.
