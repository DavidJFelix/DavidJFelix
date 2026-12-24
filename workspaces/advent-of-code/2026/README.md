# Advent of Code 2026

This year I solve the puzzles with AI agents, in Rust.

## The model for my solution

| Day | Model                                 | Effort | Agent       | Conversation                                   |
| --- | ------------------------------------- | ------ | ----------- | ---------------------------------------------- |
| 1   | Claude Opus 5.5 (`claude-opus-5-5`)   | medium | Claude Code | [`prompt.md`](rust/day1/davidjfelix/prompt.md) |
| 2   | Claude Fable 5.2 (`claude-fable-5-2`) | high   | Claude Code | [`prompt.md`](rust/day2/davidjfelix/prompt.md) |

## How I solve each day

1. I work with an AI agent to write my solution. The agent does not get the puzzle text or my input
   file. I tell it what I want and how the data flows, and it writes the code.
2. After my solution gives the correct answer, I compare models on the same puzzle. Subagents in
   Claude Code each get the puzzle prompt. They do not get source code. They get only the clippy
   rules: the lint tables and policy in the root `Cargo.toml`, the root `clippy.toml`, and the
   toolchain pin in `rust-toolchain.toml`. The subagent models are:
   - Claude Haiku 5.5 (`claude-haiku-5-5`)
   - Claude Sonnet 5.5 (`claude-sonnet-5-5`)
   - Claude Opus 5.5 (`claude-opus-5-5`)
   - Claude Fable 5.2 (`claude-fable-5-2`), for days 1 and 2
   - Claude Sonnet 5.6 (`claude-sonnet-5-6`), for day 2
   - Claude Opus 5.6 (`claude-opus-5-6`), for day 2
3. Outside of Claude Code, I give the same prompt to some open models.

All the solutions for a day stay in the Advent of Code folder for that day. Each solution names the
exact model that wrote it, my own solution included.

## The models for the subagent solutions

<!-- cSpell:ignore xhigh -->

| Day | Model                                   | Effort | Agent       | Conversation                                         |
| --- | --------------------------------------- | ------ | ----------- | ---------------------------------------------------- |
| 1   | Claude Haiku 5.5 (`claude-haiku-5-5`)   | xhigh  | Claude Code | [`prompt.md`](rust/day1/claude-haiku-5-5/prompt.md)  |
| 1   | Claude Sonnet 5.5 (`claude-sonnet-5-5`) | xhigh  | Claude Code | [`prompt.md`](rust/day1/claude-sonnet-5-5/prompt.md) |
| 1   | Claude Opus 5.5 (`claude-opus-5-5`)     | xhigh  | Claude Code | [`prompt.md`](rust/day1/claude-opus-5-5/prompt.md)   |
| 1   | Claude Fable 5.2 (`claude-fable-5-2`)   | xhigh  | Claude Code | [`prompt.md`](rust/day1/claude-fable-5-2/prompt.md)  |
| 2   | Claude Haiku 5.5 (`claude-haiku-5-5`)   | xhigh  | Claude Code | [`prompt.md`](rust/day2/claude-haiku-5-5/prompt.md)  |
| 2   | Claude Sonnet 5.6 (`claude-sonnet-5-6`) | xhigh  | Claude Code | [`prompt.md`](rust/day2/claude-sonnet-5-6/prompt.md) |
| 2   | Claude Opus 5.6 (`claude-opus-5-6`)     | xhigh  | Claude Code | [`prompt.md`](rust/day2/claude-opus-5-6/prompt.md)   |
| 2   | Claude Fable 5.2 (`claude-fable-5-2`)   | xhigh  | Claude Code | [`prompt.md`](rust/day2/claude-fable-5-2/prompt.md)  |

## Layout

```text
2026/
  inputs/dayN.txt            puzzle inputs (git ignores them)
  rust/dayN/
    prompt.md                the prompt that every model gets, written after I solve the day
    davidjfelix/
      prompt.md              the model I use, and what I tell it about the result and the data flow
      context/               the session context
      solution/              my Cargo crate
    claude-haiku-5-5/
      prompt.md              the conversation that wrote the solution
      context/
      solution/              the Cargo crate that the model writes
    claude-sonnet-5-5/       (same as claude-haiku-5-5)
    claude-opus-5-5/         (same as claude-haiku-5-5)
    claude-fable-5-2/        (same as claude-haiku-5-5, for days 1 and 2 only)
    claude-sonnet-5-6/       (same as claude-haiku-5-5, for day 2 only)
    claude-opus-5-6/         (same as claude-haiku-5-5, for day 2 only)
```

There are folders for days 1 to 12. Each folder name under `rust/dayN/` is the exact model name,
except `davidjfelix/`, which names its model in `prompt.md`. For an open model, add a folder with
the same contents, named with the model name.

Each `context/` folder keeps the session as Claude Code saves it: the JSONL transcript from
`~/.claude/projects/`, and the `/export` output. The transcript has the prompts, the tool calls, and
the thinking blocks that the model returned.

Each `solution/` folder is a member of the root Cargo workspace. Name the crate
`<folder>-aoc2026-dayN`, for example `claude-opus-5-5-aoc2026-day1`, and copy `LICENSE.MIT.md` and
`LICENSE.Apache-2.0.md` into it. Its `Cargo.toml` takes `edition`, `license`, and `publish` from the
workspace and sets `[lints] workspace = true`, as the `davidjfelix/` crates do. Run a day from any
directory with `cargo run -p davidjfelix-aoc2026-dayN`. The models do not get the `davidjfelix/`
folder.

Git ignores `inputs/`, because Advent of Code asks that users do not share their inputs.
