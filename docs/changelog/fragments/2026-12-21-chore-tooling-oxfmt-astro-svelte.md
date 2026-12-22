### chore(tooling): format Astro and Svelte with oxfmt instead of Biome

oxfmt 0.83 formats `.astro` files natively, and its bundled `prettier-plugin-svelte` formats
`.svelte` files when `.oxfmtrc.json` sets `svelte: true`. Biome's formatter is now off, and the four
apps that ran `biome format` in their `format` scripts no longer do. Biome only formatted Astro
frontmatter and Svelte script blocks. oxfmt formats the whole file, so the first run changed 29
files. The Astro builds are byte-identical before and after. The Svelte builds differ only in where
long text lines wrap, which HTML collapses. This is one step toward removing Biome.
