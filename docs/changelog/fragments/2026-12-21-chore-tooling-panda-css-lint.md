### chore(tooling): lint Panda CSS styles with the Panda plugin

The nine Panda CSS apps run `@pandacss/eslint-plugin` 2.7.0 as an oxlint JS plugin, with its nine
`recommended` rules at `error`. The rules are in `.config/oxlint-panda.jsonc`, and each app's
`.oxlintrc.jsonc` extends that file and loads the plugin. The rules check JS and TS files only (see
`linting.md`). Turbo's lint task hashes the shared file.

In JS and TS files, all 42 findings were in revision.city, and they are fixed:

- Raw colors are tokens now. The diff greens and reds are the `diffs.added` and `diffs.deleted`
  tokens in `panda.config.ts`. The blue behind the plus icon in the empty comments list is
  `diffs.modified`. Alpha values use the opacity modifier (`diffs.added/15`, `black/10`,
  `current/20`).
- The badge tint is the `diffs.badgeTint` token. Each badge sets `--colors-diffs-badge-tint`, as
  `diffsChromeMapping` sets the other `diffs` tokens.
- `currentColor` and `inherit` escape hatches are the `current` token and the `inherit` keyword.
- Panda reported three cascade-order problems. The `_light` style of that plus icon came after its
  `_dark` style, so `_light` won where both matched; it is now a base style with a `_dark` override.
  The menu animation used two raw `data-state` selectors that Panda orders by their text; it now
  uses the `_open` and `_closed` conditions.
