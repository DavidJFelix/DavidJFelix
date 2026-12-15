### feat(revision.city): add the Full Diff and Semantic Diff tabs behind a flag

With the `semantic-diff-tab` flag on, the diff window has a thin row of two tabs over the viewer.
"Full Diff" is the view of before and opens at page load. "Semantic Diff" lists the symbol changes
of the whole diff in the main pane, as a first version of the Semantic Diff page. A click on a file
or a symbol there, or in the sidebar, opens "Full Diff" at that code. The Full Diff panel stays
mounted while "Semantic Diff" is open, so it keeps its scroll position. The first open of "Semantic
Diff" starts the symbol reads, as the Symbols tab of the sidebar does, and a new diff opens on "Full
Diff" again. With the flag off, the diff window is as before. The flag is on in local and preview
builds and off in production.
