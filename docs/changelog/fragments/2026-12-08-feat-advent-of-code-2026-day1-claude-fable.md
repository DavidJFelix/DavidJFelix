### feat(advent-of-code): add the Claude Fable 5.2 solution for 2026 day 1 part one

Claude Fable 5.2 (`claude-fable-5-2`) solved part one of day 1 in its own crate,
`claude-fable-5-2-aoc2026-day1`, in `rust/day1/claude-fable-5-2/solution`. The model got the puzzle
text and did not read the `davidjfelix` solution.

The crate uses only the standard library. It counts the containers for each ID, and multiplies the
three IDs that have the most containers. The puzzle does not say which ID to use if two IDs tie for
third place. For such a list, the crate returns an error. A test runs the example list from the
puzzle and gets `186276`.
