### chore(tooling): Tailwind arbitrary values are lint errors

`tailwindcss/no-arbitrary-value` runs at `error` in f311x and ravrun, and all 29 findings are fixed
with theme tokens. With this change, no oxlint rule in the repository runs at `warn`.

- Values that the default theme already has use its classes: `min-h-11`, `min-w-4xl`, `max-w-4/5`
  and `rounded-xs`.
- Other values become tokens in each app's `styles.css`: a code font size, the small button radius
  and text size, the tooltip arrow offset, and ravrun's week grid columns.
- The f311x loader animations are `--animate-*` tokens, with their keyframes from the prompt-kit
  registry. Before, the keyframes were missing, so the chat's typing indicator did not move.
- f311x allows a class that is only a runtime variable, such as Radix's tooltip origin. The rule
  documents this `allowVariables: "runtime"` option for Radix.
- f311x's `cn` tells tailwind-merge about the new tokens. Without them, it removed `text-code` when
  a text color came after it.
