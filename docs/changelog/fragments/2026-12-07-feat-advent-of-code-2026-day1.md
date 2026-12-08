### feat(advent-of-code): add my 2026 day 1 solution

My day 1 solution reads the container ids with a chumsky parser into a `ContainerId` newtype over
`u64`. It counts how many times each id is seen, and prints the product of the three most common ids
and then the product of the three least common ids. It returns a `thiserror` error when a tie
crosses the cut-off, when there are fewer distinct ids than the count, or when a product overflows
`u64`. `prompt.md` keeps the conversation with Claude Opus 5.5 at medium effort, and the 2026 README
names the agent for each day.
