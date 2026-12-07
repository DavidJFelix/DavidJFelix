### feat(advent-of-code): solve 2026 day 1 part one

My day 1 solution reads the container ids with a chumsky parser into a `ContainerId` newtype over
`u64`. It counts how many times each id is seen, takes the three most common ids, and prints their
product. It returns a `thiserror` error when a tie crosses the cut-off, when there are fewer
distinct ids than the count, or when the product overflows `u64`. `prompt.md` keeps the conversation
with Claude Opus 5.5 at medium effort, and the 2026 README names the agent for each day.
