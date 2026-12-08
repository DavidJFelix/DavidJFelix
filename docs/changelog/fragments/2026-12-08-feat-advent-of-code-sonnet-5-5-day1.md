### feat(advent-of-code): add the Claude Sonnet 5.5 solution for 2026 day 1

The Claude Sonnet 5.5 crate for day 1 solves both parts. It reads one container id per line and
counts how many times each id appears. It prints the product of the three most common ids, and then
the product of the three least common ids. The crate uses only the standard library.

The crate returns an error in four cases. A line is not an id. The list has fewer than three
distinct ids. The third id and the next id in the ranking appear the same number of times. A product
does not fit in a `u64`. The tests include the puzzle example for each part, which gives 186276
and 193050.

The `prompt.md` file beside the `solution` folder keeps the conversation with Claude Sonnet 5.5. The
2026 README links to it.
