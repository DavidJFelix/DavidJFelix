# Agents

Entry point for AI coding agents operating on this repository. Start here; everything else is linked
from this file.

## Repository overview

Personal monorepo containing web applications, exercises, and configuration. The repo root is the
one bun workspace, driven by Turborepo from the root `turbo.jsonc`: its members are the web apps and
the packages they share (`workspaces/web-apps/`), the services that run outside Cloudflare
(`workspaces/services/`), and the JavaScript and TypeScript exercises (`workspaces/joy-of-react/`,
`workspaces/advent-of-code/2020/*/typescript`), all on one `bun.lock`. Every Rust crate is a member
of the root Cargo workspace. The harnesses under `workspaces/harnesses/` keep their own install
roots. Two trees stay outside every workspace on purpose, as non-compiling one-offs:
`workspaces/daily-ui/` and the Zig day of Advent of Code 2023. Shared dev tooling is managed via
mise (`.config/mise.toml`).

## Key paths

| Path                   | Description                                                                                                                                                                             |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `workspaces/web-apps/` | The web apps, all members of the root bun workspace: `apps/` (one directory per app, see [docs/projects.md](docs/projects.md)), `packages/` (shared code apps import as workspace deps) |
| `workspaces/services/` | Services that run in containers, not on Cloudflare Workers (one directory per service)                                                                                                  |
| `docs/contributing/`   | Style mini guides -- naming, testing, linting, config, scripting, tooling, CI, project docs                                                                                             |
| `docs/agents/`         | Agent workflow docs -- issue tracker, triage labels, domain docs, Depot CI triage                                                                                                       |
| `docs/projects/`       | Active project plans and progress notes (ephemeral working notes)                                                                                                                       |
| `docs/changelog/`      | Monthly change history (the durable record); PRs add fragments in `fragments/`                                                                                                          |
| `workspaces/`          | Project trees: the web apps, the services, and the exercises (root workspace members), and the harnesses (each its own install root)                                                    |
| `.agents/agents/`      | Agent personas -- the author-side team and the review bench (solid copies)                                                                                                              |
| `.agents/skills/`      | Claude Code skills (solid copies)                                                                                                                                                       |
| `.config/`             | Shared tooling config (mise, cspell)                                                                                                                                                    |
| `bin/`                 | Repo-root bun scripts, fronted by mise tasks                                                                                                                                            |

`.agents/` is the tool-agnostic source of truth for skills and personas; `.claude/skills/` and
`.claude/agents/` hold tracked symlinks into it, because Claude Code only discovers `.claude/`. When
adding a skill or persona, put the solid copy in `.agents/` and symlink it from `.claude/` (one
symlink per skill folder / agent file -- never symlink the whole directory).

## Hard rules

The non-negotiable rules, one line each. Follow the link before working in that area.

- **Naming**: lowercase kebab-case for every file and directory; documented exceptions only --
  [file-naming.md](docs/contributing/file-naming.md)
- **Code style**: formatters own formatting; immutable data + functions over classes; named
  arguments (`XxxParams`/`XxxProps`/`XxxOptions`); bash under 10 lines --
  [code-style.md](docs/contributing/code-style.md)
- **Interface style**: UI work follows the vendored `better-*` skills (one owner per domain);
  `/better-interface` for holistic reviews; the vendored copies are read-only --
  [interface-style.md](docs/contributing/interface-style.md)
- **Comments**: short, one line by default; behavior lives in names, types, and tests, never in
  prose that can drift from the code; the last resort after renaming, typing, and restructuring;
  Simplified Technical English wording and glossary terms; doc-format comments only on the exported
  surface of shared and published packages; before each push that adds or edits a comment or prose,
  run the `comment-review` skill over your diff --
  [comment-style.md](docs/contributing/comment-style.md)
- **Emojis**: only where one carries information -- a status icon, or feedback that tells the reader
  a result (the pass and fail marks in the preview comment); never as flavor on a heading, a title,
  a commit message, or a sentence
- **Commits/PRs**: [conventional commit](https://www.conventionalcommits.org/) PR titles; every PR
  adds a changelog fragment in `docs/changelog/fragments/` -- monthly files are written only by the
  roll-up (`mise run changelog:rollup`), never by PRs -- [CONTRIBUTING.md](CONTRIBUTING.md)
- **Review findings**: fix only the Revision City findings the PR owner picks, in one push; after
  the push, reply in each thread you addressed and resolve it --
  [CONTRIBUTING.md](CONTRIBUTING.md#answering-revision-city-findings)
- **Testing**: co-located tests, no `describe` blocks, no lifecycle hooks; deployed apps carry a
  smoke gate -- [testing.md](docs/contributing/testing.md)
- **Scripts**: mise task first, then a bun script in `bin/`; bash only when trivial; `sed` and
  `perl` are banned everywhere, CI included --
  [scripting-style.md](docs/contributing/scripting-style.md)
- **Packages**: bun (`bun install` / `bun run`; vitest and the node toolchain stay); `yarn` and
  `pnpm` banned; `uv`, never `pip`; one lockfile per project --
  [tooling-standard.md](docs/contributing/tooling-standard.md)
- **Config**: prefer `.config/`; real-language config over JSONC over TOML over JSON over YAML --
  [configuration-style.md](docs/contributing/configuration-style.md)
- **Lint findings**: fix them; never disable rules or exclude files to dodge one --
  [linting.md](docs/contributing/linting.md)
- **Spelling**: fix typos; the global dictionary takes only globally recognizable words; system
  vocab gets a named topic dictionary or sits beside its source; IDs are ignored inline, in full --
  [spelling.md](docs/contributing/spelling.md)
- **Project docs are ephemeral**: plans and progress live in `docs/projects/<name>/`; when done,
  capture in the changelog and delete -- [project-docs.md](docs/contributing/project-docs.md)
- **Deployment**: Cloudflare, except the services in `workspaces/services/`, which run on AWS.
  Vercel has been dropped -- remove references when encountered

## Where things are documented

- [CONTRIBUTING.md](CONTRIBUTING.md) -- PR workflow, changelog process, index of the style guides
- [docs/contributing/](docs/contributing/) -- the style mini guides themselves
- [docs/agents/issue-tracker.md](docs/agents/issue-tracker.md) -- hybrid tracker: markdown project
  docs plus terse GitHub issues for human-only tasks
- [docs/agents/triage-labels.md](docs/agents/triage-labels.md) -- canonical GitHub issue labels
- [docs/agents/depot-ci.md](docs/agents/depot-ci.md) -- reading Depot CI failures: GitHub check runs
  carry no output, so use the depot CLI (`run list`, `diagnose`, `logs`, `artifacts`)
- [docs/agents/domain.md](docs/agents/domain.md) -- how to consume `CONTEXT.md` glossaries and ADRs
- [CONTEXT-MAP.md](CONTEXT-MAP.md) -- per-app domain contexts and ADR locations
- [docs/projects.md](docs/projects.md) -- active project index (also the app portfolio map)
- [docs/changelog/](docs/changelog/) -- monthly change history

## Agent team

An author-side team lives in `.agents/agents/` beside the review bench. The `director` is the entry
point for multi-persona work: it forms goals with the user, staffs and briefs the team, and referees
engineered tension between teammates (asymmetric briefs, fresh-eyes fix loops, author recusal).

| Persona             | Role                                                        |
| ------------------- | ----------------------------------------------------------- |
| `director`          | Goals, staffing, briefs, the work ledger -- the entry point |
| `planner`           | Decomposes goals into incremental, verifiable steps         |
| `product`           | Whether a feature matters and the just-enough version       |
| `researcher`        | Verified prior art: monorepo, platform, then ecosystem      |
| `architect`         | Consolidates recurring problems into libraries and patterns |
| `developer`         | Builds to the brief; ponytail lite                          |
| `simplifier`        | Deletes and simplifies working code; ponytail ultra         |
| `tester`            | Adversarial test author -- tries to prove it does not work  |
| `platform-engineer` | CI, deploy pipelines, the Cloudflare paved road             |

Author/judge sibling pairs: product/product-reviewer, tester/testing-reviewer,
platform-engineer/tooling-reviewer, and architect + simplifier/engineering-reviewer. Shared doctrine
lives in the style guides: [ponytail.md](docs/contributing/ponytail.md) and
[evidence-discipline.md](docs/contributing/evidence-discipline.md).

## Review personas

Seven focused reviewers live in `.agents/agents/`. Each answers one question and reports only
findings that would change a decision -- "just enough" applies to reviews too. Run the relevant ones
together with the `/panel-review` skill, or invoke one directly as a subagent.

| Persona                | Question                                                  |
| ---------------------- | --------------------------------------------------------- |
| `design-reviewer`      | Does this look good -- consistent, calm, free of noise?   |
| `product-reviewer`     | Does this meet the desire just enough, with no extras?    |
| `engineering-reviewer` | Is this well organized, right-sized, and easy to work in? |
| `testing-reviewer`     | Do the tests prove it works and will not regress?         |
| `benchmark-reviewer`   | Is there a numeric goal, and can we measure against it?   |
| `tooling-reviewer`     | Does this reduce friction in the development loop?        |
| `security-reviewer`    | Is this safe to ship?                                     |

## Sub-folder agent docs

Folders may define their own `AGENTS.md` when they need additional context or instructions beyond
what this top-level file provides. They are optional -- add one only when a folder has guidance
worth documenting.

- [workspaces/web-apps/apps/calendar-visualizer/AGENTS.md](workspaces/web-apps/apps/calendar-visualizer/AGENTS.md)
