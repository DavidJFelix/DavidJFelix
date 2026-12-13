### refactor(revision.city): lift the symbol diffs out of the sidebar

The diff window now makes the sidebar store and reads the symbol diffs. The sidebar gets both as
props, so a later change can show the symbol diffs outside the sidebar from the same state. The
store now lives as long as the diff window. So it starts again at each load of a diff, also at a
retry, as the sidebar did before. A visitor sees no change. The symbol reads still start at the
first open of the Symbols tab.
