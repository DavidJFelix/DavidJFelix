### chore(tooling): spell-check and format the Markdown of the exercise trees and dotfiles

The spell check and the root Markdown format check now read `Exercism/`, `dotfiles/`, and every tree
under `workspaces/`, so frozen exercise code can no longer drift without a failed check. Two trees
stay outside every check on purpose: `workspaces/daily-ui/` and the Zig day of Advent of Code 2023.
The web apps and shared packages keep their own Markdown checks.

`.config/cspell.jsonc` skips the Advent of Code puzzle inputs, the docs and metadata that the
Exercism CLI writes on each download, and an iTerm2 preferences export. The root `.prettierignore`
skips the same Exercism CLI docs and the Joy of React course licenses, because their line breaks
carry a list layout.

The change fixes typos in place: test names and test data in the Exercism tests, three typos in
`dotfiles/`, and the variable names in the dotfiles setup script. New topic dictionaries hold the
Homebrew, Vim, macOS, JetBrains, and git names in `dotfiles/`, and an `advent-of-code` dictionary
holds puzzle vocabulary by year and day. The bundled `fonts` and `git` dictionaries are now on, so
`words` no longer needs `consolas`, `menlo`, `grotesk`, and `worktree`. Prettier reformats 34
Markdown files, and a cspell override skips the code blocks and code spans in the Advent of Code
Markdown, where the puzzle example data sits. The `ci-docs` path filters now match the new trees.
