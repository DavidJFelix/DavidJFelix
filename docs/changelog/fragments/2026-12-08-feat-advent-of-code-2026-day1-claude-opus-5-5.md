### feat(advent-of-code): Claude Opus 5.5 solves 2026 day 1

Claude Opus 5.5, at extra high effort, wrote a solution to both parts of 2026 day 1 in
`workspaces/advent-of-code/2026/rust/day1/claude-opus-5-5/solution`. It worked from the puzzle text
and the lint rules, not from the other solutions for the day. The program uses only the standard
library, and the tests use `test-case`. The program counts each ID, then multiplies the three most
common IDs (part one) or the three least common IDs (part two). If the IDs in third and fourth place
occur equally often, that part returns an error and does not guess. The example gives 186276
and 193050.
