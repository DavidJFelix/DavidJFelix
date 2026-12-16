### feat(revision.city): fold the proof of a review comment into a section

A user said that the proof in an inline review comment reads like a wall of text. A comment now
shows the finding's body without the proof, and the proof follows in a folded `Proof` section. The
suggestion stays above the body.

The check of a finding now answers with a list of quotes and a conclusion, in place of one text. The
section shows one bullet for each quote: its claim, a link to its file, and the quoted lines. The
conclusion follows the list.

The link goes to the file at the reviewed commit, on the quoted lines. For a quote from the diff,
the app finds the lines in the diff. For a quote from a file that the check read, the check gives
the line numbers. A quote that is in no place of the diff, or in two, links to its file without
lines. The app links a file only when its path is the chunk's file or a file that the check read.
Another path shows as text.

The proof is now its own field of a finding. Only the check of the finding sets it: a `proof` in a
reviewer's answer is ignored. An answer with the proof as one text still counts, and the section
then shows only that text. A malformed quote or field does not fail the check: the check drops it
and keeps the rest. An answer with no usable quote, claim, or conclusion fails the check, as an
empty proof did.

When the body or the conclusion can leave a code block open, a hidden closing fence goes after it.
Comments and saved results from before this change keep the proof in the body.
