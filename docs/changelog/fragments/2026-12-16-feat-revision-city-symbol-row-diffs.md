### feat(revision.city): show the diff of a symbol under its row

Each symbol row with a changed line on the Semantic Diff page now has a "Show the diff" control with
its added and deleted line counts. It opens only the lines of that symbol, with their real line
numbers, in the unified view with the colors and settings of the Full Diff, and the worker pool
highlights them. A change inside the symbol that has a row of its own shows under that row only. The
diff starts open only on a row whose effect is unknown, for the first 6 such rows with at most 40
changed lines. The tab is still behind the `semantic-diff-tab` flag.
