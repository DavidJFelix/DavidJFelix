### feat(advent-of-code): add the Claude Fable 5.2 solution for 2026 day 2

Claude Fable 5.2 (`claude-fable-5-2`) solved both parts of day 2 in its own crate,
`claude-fable-5-2-aoc2026-day2`, in `rust/day2/claude-fable-5-2/solution`. The model got the puzzle
text and did not read the other day 2 solutions. The conversation is in
`rust/day2/claude-fable-5-2/prompt.md`. The 2026 README has a row for the model and now names it for
days 1 and 2.

The crate uses the standard library, and the `test-case` crate for its tests. The robot starts on a
red waypoint. For each instruction, the crate counts the waypoints from the robot to the next
waypoint of the color that the instruction names. Part one is the sum of these distances. The tests
run the four example programs from the puzzle and get the distances `16`, `11`, `30`, and `35`.

Part two sorts the instructions by distance from the start, furthest first. Then it adds the
distances as part one does. One sort is enough. After the robot moves to the furthest instruction,
the unused instructions keep their order of distance from the robot. The tests get `32`, `33`, `55`,
and `103` for the four example programs of part two. For five programs, a test also makes sure that
each instruction is the furthest of the unused instructions.

The crate removes the white space at the end of the input. Each character before that must be one of
the six color letters. If a character is not, the crate reports the position of the first such
character and gives no answer.
