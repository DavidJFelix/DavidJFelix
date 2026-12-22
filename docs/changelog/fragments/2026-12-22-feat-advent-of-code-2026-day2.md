### feat(advent-of-code): add my 2026 day 2 solution

My day 2 solution reads the waypoint instructions with a chumsky parser into a `WaypointColor` enum.
Part one starts at red and adds the distance from each waypoint color to the next one. A match gives
each distance. Part two counts each color in the program and puts the colors in an order that takes
the longest steps first. It then adds the distances of that program in the same way. `prompt.md`
keeps the conversation with Claude Fable 5.2 at high effort, and the 2026 README names that model
for day 2.
