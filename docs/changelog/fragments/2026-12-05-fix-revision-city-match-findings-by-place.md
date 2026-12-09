### fix(revision.city): match a finding to its earlier comment by place, not by wording

A run that did not come from saved chunk reviews could word a problem in another way than the run
before it. The fingerprint of a finding was a hash of its words, so the fingerprint changed, and the
review posted the finding again on the same line. The summary comment and the resolved threads then
did not know that the two findings were the same.

Now a finding at the same reviewer, path, and end line as a review comment of the app on the pull
request takes over the fingerprint in that comment, and the review does not post it again. A finding
that is more severe than that comment is a new problem: it gets its own comment, so that a resolved
thread does not hide it. A comment whose line is outdated matches nothing. A finding that matches no
comment gets a new fingerprint, which now also holds its end line. The summary comment uses the
fingerprints that the post step gives, so a finding whose thread a maintainer resolved stays
resolved when a later run words it in another way. Old comments keep their markers and match by
place too. The step `post review` is now `post findings`, because its result has the fingerprints.
