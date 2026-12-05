### feat(advent-of-code): add the 2026 Rust workspace with days 1 to 5

`workspaces/advent-of-code/2026/` follows the 2022 layout: one crate for each day in `rust/dayN/`,
and the puzzle inputs in `inputs/dayN.txt`. The root Cargo workspace now includes the new crates.
Each crate has a `part_one` and a `part_two` function, a `main` that reads the input of the day, and
two ignored tests for the puzzle example. The crates use the 2024 edition and have no dependencies.

Git ignores the inputs, because Advent of Code asks that users do not share them. The 2022 inputs
stay in the repository.

A README in the 2026 folder gives the plan for this year: solve the puzzles with AI agents that do
not see the puzzle, and then with Claude Haiku 5.5, Sonnet 5.5, Opus 5.5, and some open models that
get only the puzzle prompt. Each solution names the exact model that wrote it.
