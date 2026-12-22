### chore(tooling): sort imports with oxfmt instead of Biome

oxfmt's `sortImports` option now sorts imports in the JS, TS, Astro, Svelte, and Vue files, and
Biome's `organizeImports` assist is off. The groups in `.oxfmtrc.json` match Biome's order, so only
13 files changed. 11 of them are root and battleground scripts, which Biome never checked. oxfmt
does not sort the names inside the braces or `export ... from` lines. oxlint's
`import/no-duplicates` rule is now an error, because oxfmt does not merge duplicate imports as Biome
did. This is one step toward Biome for CSS linting only.
