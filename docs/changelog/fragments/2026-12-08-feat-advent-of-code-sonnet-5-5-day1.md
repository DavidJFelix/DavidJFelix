### feat(advent-of-code): add the Claude Sonnet 5.5 solution for 2026 day 1 part one

The Claude Sonnet 5.5 crate for day 1 solves part one. It reads one container id per line and counts
how many times each id appears. It prints the product of the three most common ids. The crate uses
only the standard library.

The crate returns an error in four cases. A line is not an id. The list has fewer than three
distinct ids. The third and the fourth most common ids appear the same number of times. The product
does not fit in a `u64`. The tests include the puzzle example, which gives 186276.
