### feat(revision.city): show the latest review on an inbox row

An inbox item can now carry the latest Revision City review of its pull request, and the row shows
it as an icon and a few words: the review is running, it passed, its number of findings, it did not
finish, its findings are resolved, or its findings are dismissed. Only findings and a review that
did not finish have a strong color. From 640px the status sits at the end of the second line, below
the update time; on a narrow screen it starts the line of details. Its tooltip says when the review
finished or started and the highest severity of its findings. `/api/inbox` does not send reviews
yet, so production looks the same until the endpoint fills them in.
