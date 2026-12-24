### feat(advent-of-code): add Opus 5.6 solution for 2026 day 2

Claude Opus 5.6 solves Advent of Code 2026 day 2 in
`workspaces/advent-of-code/2026/rust/day2/claude-opus-5-6/solution`. The model got the puzzle text
and the lint rules, and it did not read the other solutions for the day. The crate parses the
program of the robot into colors, and adds the distance to each target waypoint. For part two, it
sorts the colors by their distance from the starting color, with the furthest color first. The tests
cover each example from the puzzle. The conversation is in `claude-opus-5-6/prompt.md`, and the 2026
README lists the model.
