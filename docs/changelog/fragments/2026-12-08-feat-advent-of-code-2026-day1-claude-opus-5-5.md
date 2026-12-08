### feat(advent-of-code): Claude Opus 5.5 solves 2026 day 1 part one

Claude Opus 5.5, at extra high effort, wrote a solution to 2026 day 1 part one in
`workspaces/advent-of-code/2026/rust/day1/claude-opus-5-5/solution`. It worked from the puzzle text
and the lint rules, not from the other solutions for the day. The program uses only the standard
library, and the tests use `test-case`. The program sorts the IDs, counts each run of equal IDs, and
multiplies the three most common IDs with a checked multiplication. If the third and fourth most
common IDs occur equally often, the program returns an error and does not guess. The example
gives 186276.
