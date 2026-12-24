# Day 2: my prompts to Claude Opus 5.6

Model: Claude Opus 5.6 (`claude-opus-5-6`) at xhigh effort, in Claude Code.

<!-- Typed as written, and the effort level: cSpell:ignore rumbly xhigh -->

**Felix:**

ok - spin up an opus thread on xhigh and give it this prompt and tell it not to look at my solution
but to solve it using rust in its own directory:

--- Day 2: Fulminating Farmland ---\
You ride the train to its first stop: a large farm surrounded by fields. The Elves explain that
you're not actually here for anything the farm grows; apparently, this farm also collects thunder
from passing storms. This explains the surprisingly rumbly crates being loaded onto the train.\
In an attempt to distance yourself from the noise, you take a walk and explore some of the farm.
After a few minutes, you come across some Elves tinkering with an interesting-looking robot.\
From a brief conversation, you learn that the robot's job is to follow a long series of colorful
waypoints, automatically watering, fertilizing, and weeding as it travels. The Elves are trying to
figure out how far the robot's current program will take it.\
The waypoints appear in a repeating pattern of six colors: red (`r`), orange (`o`), yellow (`y`),
green (`g`), blue (`b`), and violet (`v`). The robot starts at a red waypoint. So, the first few
waypoints look like this:

```
roygbvroygbvroygbvroygbvroygbvroygbvroygbvroygbv...
```

The robot has a program (your puzzle input) which tells it which color of waypoint to go to next.
The robot always goes to the very next waypoint of the indicated color. So, if the robot were at a
red waypoint, an instruction of `o` would cause it to travel a distance of `1` (to the waypoint
directly in front of it), while an instruction of `r` would cause it to travel a distance of `6`
before it found the next red waypoint.\
For example, using `^` to mark the robot's current position, suppose the robot had a program of
`obbvb`:

```
roygbvroygbvroygbvroygbvroygbvroygbvroygbvroygbv
^ initial robot position

roygbvroygbvroygbvroygbvroygbvroygbvroygbvroygbv
 ^ robot travels distance 1 to next orange waypoint

roygbvroygbvroygbvroygbvroygbvroygbvroygbvroygbv
    ^ robot travels distance 3 to next blue waypoint

roygbvroygbvroygbvroygbvroygbvroygbvroygbvroygbv
          ^ robot travels distance 6 to next blue waypoint

roygbvroygbvroygbvroygbvroygbvroygbvroygbvroygbv
           ^ robot travels distance 1 to next violet waypoint

roygbvroygbvroygbvroygbvroygbvroygbvroygbvroygbv
                ^ robot travels distance 5 to next blue waypoint
```

After these instructions, the robot has traveled a total distance of `16`.\
Here are a few more examples:

- A robot with program `roygbv` would travel a total distance of `11`.
- A robot with program `vbgyor` would travel a total distance of `30`.
- A robot with program `vvvvvv` would travel a total distance of `35`.

However, the robot's actual program is much longer. Starting at a red waypoint, what distance would
the program cause the robot to travel?

**Claude:**

I'll set up a separate Rust directory for this and solve the puzzle from the prompt alone.

**Claude:**

Part one of day 2 is solved in Rust, but I need you to run it for the answer, because your puzzle
input isn't in the repo. With your input in `workspaces/advent-of-code/2026/inputs/day2.txt`, check
out the branch `claude/project-thread-v0azje` and run:

```
cargo run -p claude-opus-5-6-aoc2026-day2
```

All four examples from the puzzle pass (16, 11, 30 and 35). It also matched a separate step-by-step
walk on three random programs of 20,000 instructions.

The code is in `rust/day2/claude-opus-5-6/solution`, in draft
[PR 1450](https://github.com/DavidJFelix/DavidJFelix/pull/1450). I didn't open your day 2 solution
or the other models' solutions. If the answer is right, paste part two here and I'll add it to the
same PR.

**Felix:**

good work! here's part 2\
--- Part Two ---\
Unfortunately, you've confirmed the Elves' suspicions: this program simply won't take the robot far
enough.\
The Elves would just give the robot a longer program, but some of the keys on their keyboard are
broken, so they can't type the letters they need. The only thing they can do is rearrange the colors
in the existing program.\
However, they do know a trick for making the robot travel long distances. Whenever the robot is
about to move, it should always get the instruction that would cause it to move the furthest. So, if
the robot is at an orange waypoint, it would be best if the robot's next instruction were `o` (for
distance 6); if there aren't any `o` instructions left, the next-best instruction would be `r` (for
distance 5), and so on.\
So, your job is to rearrange the colors in the robot's program so that each color causes the robot
to move as far as possible. For example, suppose the robot had an initial program of `rybryb`:

- The robot starts at a red waypoint.
- The first instruction in the rearranged program could be `r` (distance 6), `y` (distance 2), or
  `b` (distance 4), so the first instruction should be `r`.
- The next instruction could again be `r` (distance 6), `y` (distance 2), or `b` (distance 4), so
  the next instruction should be `r`.
- Next, there are no more `r` instructions left to use; the options are `y` (distance 2) or `b`
  (distance 4). So, the next instruction should be `b`.
- Now, the options are `b` (distance 6) or `y` (distance 4), so the next instruction should again be
  `b`.
- Finally, the only instructions left are all `y`, so the last two instructions will both be `y`
  (distance 4, then distance 6).

So, the program `rybryb` could be rearranged into `rrbbyy`, giving a total distance of `32`.\
Here are a few more examples:

- The program `vrvbvg` could be rearranged into `rvvvbg`, a total distance of `33`.
- The program `groovyyoyo` could be rearranged for a total distance of `55`.
- The program `roygbvroygbvroygbv` could be rearranged for a total distance of `103`.

Use the Elves' trick to rearrange the instructions in the program. Starting at a red waypoint, what
distance would the rearranged program cause the robot to travel?

**Claude:**

Starting on part two: I'll add the furthest-first rearranging to the same crate, with the new
examples as tests.

**Claude:**

Part two is solved and pushed to [PR 1450](https://github.com/DavidJFelix/DavidJFelix/pull/1450).
Pull `claude/project-thread-v0azje` and run the same command, which now prints both answers:

```
cargo run -p claude-opus-5-6-aoc2026-day2
```

From any waypoint, the furthest move is to the same color, and the next furthest is to the color
just behind it. So the robot uses up one color at a time, and the trick comes down to sorting the
program into red, violet, blue, green, yellow, orange.

All four examples pass (32, 33, 55 and 103). It also matches a separate script that picks the
furthest instruction one step at a time, on five random programs of 20,000 instructions.

Tell me if the part two answer is right. Then I'll add `prompt.md` and the README rows as on day 1,
and mark the PR ready.

**Felix:**

ok you got it - can you please look at the day 1 opus thread and create a pr and copy this prompt
for prompt.md

**Claude:**

Great! I'll check how the day 1 Opus thread wrote its `prompt.md`, then add ours to PR 1450.
