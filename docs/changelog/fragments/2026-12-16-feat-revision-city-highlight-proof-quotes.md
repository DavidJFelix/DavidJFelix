### feat(revision.city): highlight the quoted lines of a review proof

In the `Proof` section of a review comment, the code block of a quote now names the language of the
quoted file, such as `typescript` for a `.ts` file. So GitHub highlights the quoted lines. The app
reads the language from the extension of the path. A file type that is not in its list gets a plain
code block, as before. The quoted lines also get no zero-width spaces now. The app writes the fence
and the indent of that code block, so the quoted lines cannot leave it.
