### feat(advent-of-code): add the Claude Fable 5.2 solution for 2026 day 1

Claude Fable 5.2 (`claude-fable-5-2`) solved both parts of day 1 in its own crate,
`claude-fable-5-2-aoc2026-day1`, in `rust/day1/claude-fable-5-2/solution`. The model got the puzzle
text and did not read the `davidjfelix` solution. The conversation is in
`rust/day1/claude-fable-5-2/prompt.md`, and the 2026 README has a row for the model.

The crate uses only the standard library. It counts the containers for each ID. Part one multiplies
the three IDs that have the most containers, and part two multiplies the three IDs that have the
fewest. The puzzle does not say which ID to use if two IDs tie for third place. For such a list, the
part with the tie returns an error, and the other part still gives its answer. The tests run the
example list from the puzzle and get `186276` for part one and `193050` for part two.
