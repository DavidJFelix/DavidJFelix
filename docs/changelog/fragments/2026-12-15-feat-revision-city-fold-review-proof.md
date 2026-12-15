### feat(revision.city): fold the proof of a review comment into a section

A user said that the proof in an inline review comment reads like a wall of text. A comment now
shows the finding's body without the proof, and the proof follows in a folded `Proof` section. The
suggestion stays above the body.

The proof is now its own field of a finding. Only the check of the finding sets it: a `proof` in a
reviewer's answer is ignored. The section can also show a list of quotes, each with its claim, its
file, and the quoted lines. A file that the app resolved links to the file at the reviewed commit.
The check does not give quotes yet; a later change makes it do so. When the body or the conclusion
can leave a code block open, a hidden closing fence goes after it. Comments and saved results from
before this change keep the proof in the body.
