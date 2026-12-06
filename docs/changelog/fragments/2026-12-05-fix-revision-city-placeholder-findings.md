### fix(revision.city): do not accept placeholder text as a finding or a proof

The examples of the answer shape in the prompts of the chunk review and of the finding check held
`...` as values, and a model copied them: on #910 a review posted a high finding whose title, body,
and suggestion were all `...`. The examples now describe each value in words.

The code also refuses what a model can still write. A finding whose title or body has no letter or
digit is malformed, so its chunk review fails and is not saved. A suggestion with no letter or digit
is dropped and the finding stays, but an empty suggestion still deletes the lines. A proof must have
a letter or digit. A proof that confirms a finding must also name the chunk's file or a file that
the check read, by its path or by its file name. Otherwise the check counts as unparsed, the chunk
review fails, and the finding is not posted.

The system prompt of the chunk reviews changes, so each saved chunk review misses one time.
