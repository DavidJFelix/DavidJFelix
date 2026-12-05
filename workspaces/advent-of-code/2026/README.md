# Advent of Code 2026

This year I solve the puzzles with AI agents, in Rust.

## How I solve each day

1. I work with an AI agent to write my solution. The agent does not get the puzzle text or my input
   file. I tell it what I want and how the data flows, and it writes the code.
2. After my solution gives the correct answer, I compare models on the same puzzle. Subagents in
   Claude Code each get the puzzle prompt. They do not get source code. They get only the clippy
   rules. The subagent models are:
   - Claude Haiku 5.5 (`claude-haiku-5-5`)
   - Claude Sonnet 5.5 (`claude-sonnet-5-5`)
   - Claude Opus 5.5 (`claude-opus-5-5`)
3. Outside of Claude Code, I give the same prompt to some open models.

All the solutions for a day stay in the Advent of Code folder for that day. Each solution names the
exact model that wrote it, my own solution included.

## Layout

- `rust/dayN/` -- a Cargo crate for each day, in the root Cargo workspace
- `inputs/dayN.txt` -- the puzzle inputs; git ignores them, because Advent of Code asks that users
  do not share them

Run a day from any directory with `cargo run -p davidjfelix-aoc2026-dayN`.
