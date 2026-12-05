### feat(advent-of-code): add the 2026 Rust workspace for days 1 to 12

`workspaces/advent-of-code/2026/rust/` has a folder for each of the 12 days. The README in `2026/`
gives the plan for this year: solve each puzzle with an AI agent that does not see the puzzle, and
then give the puzzle prompt to Claude Haiku 5.5, Sonnet 5.5, Opus 5.5, and some open models. Each
day keeps the prompt that the models get, and a folder for each model, with its session context and
its solution. Each folder name is the exact model name.

The root Cargo workspace includes each `solution/` crate. My own crate for each day has a `part_one`
and a `part_two` function, a `main` that reads the input of the day, and two ignored tests for the
puzzle example. Git ignores the inputs, because Advent of Code asks that users do not share them.
