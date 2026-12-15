# Contributing

This document is primarily for AI agents (Claude Code, GitHub Copilot) that operate on this
repository. Human contributors should also follow these conventions. Repo orientation and the hard
rules live in [AGENTS.md](AGENTS.md); the detailed style guides live in
[docs/contributing/](docs/contributing/) and are indexed below.

## PR workflow

1. Create a feature branch
2. Make changes following the style guides below
3. Open a PR with a [conventional commit](https://www.conventionalcommits.org/) title
4. Add a changelog fragment to `docs/changelog/fragments/` (never edit `docs/changelog/YYYY-MM.md`
   directly)
5. Before each push that adds or edits a comment or Markdown prose, run the `comment-review` skill
   over the branch diff. The changelog fragment is Markdown prose too. Fix the findings before you
   push, because each finding a PR reviewer posts costs a review round
6. If you touched `.config/mise.toml`, run `mise install` and commit the resulting
   `.config/mise.lock` change in the same PR; if you touched the repo-root `package.json`, run
   `bun install` there and commit the resulting `bun.lock`. CI fails on a stale lockfile either way
   (see [tooling-standard.md](docs/contributing/tooling-standard.md))

### PR title format

```
type(scope): description
```

**Types:** `feat`, `fix`, `refactor`, `docs`, `chore`, `test`

**Scopes:** the app name (`djf.io`, `calendar-visualizer`, `ravrun`, ...), `tooling`, `docs`, or
`repo`

### Changelog

Add one fragment file to `docs/changelog/fragments/`, named
`YYYY-MM-DD-<type>-<scope>-<short-slug>.md` (lowercase kebab-case; dots in scopes flatten, so
`djf.io` becomes `djf-io`). The body is exactly one entry in the monthly-file format: a
`### type(scope): description` heading followed by the prose paragraphs.

Never edit the monthly `docs/changelog/YYYY-MM.md` files -- they are only ever written by the
roll-up (`mise run changelog:rollup`), which the `cron-changelog-rollup` workflow runs weekly,
opening a PR with the result. Fragments from parallel PRs merge without conflicts because each PR
adds its own file. See [docs/changelog/README.md](docs/changelog/README.md) for format details.

## Style guides

One mini guide per concern, in `docs/contributing/`. Read the guide before working in its area;
[AGENTS.md](AGENTS.md#hard-rules) carries the one-line versions.

| Guide                                                                | Owns                                                   |
| -------------------------------------------------------------------- | ------------------------------------------------------ |
| [code-style.md](docs/contributing/code-style.md)                     | formatting defaults, functional shape, named arguments |
| [comment-style.md](docs/contributing/comment-style.md)               | when a comment earns its place, STE wording, API docs  |
| [interface-style.md](docs/contributing/interface-style.md)           | the vendored better-\* interface skills and their use  |
| [file-naming.md](docs/contributing/file-naming.md)                   | kebab-case rule and the framework-imposed exceptions   |
| [testing.md](docs/contributing/testing.md)                           | test style, smoke/e2e runtime gates, coverage ratchets |
| [linting.md](docs/contributing/linting.md)                           | fix findings, don't silence them                       |
| [spelling.md](docs/contributing/spelling.md)                         | the unknown-word ladder; dictionary vs local vs ignore |
| [configuration-style.md](docs/contributing/configuration-style.md)   | config file placement, scoping, and format             |
| [scripting-style.md](docs/contributing/scripting-style.md)           | language order, bun scripts, the sed/perl ban          |
| [tooling-standard.md](docs/contributing/tooling-standard.md)         | tool ownership per concern, ecosystem defaults         |
| [github-actions-style.md](docs/contributing/github-actions-style.md) | workflow naming, paths filters, parallelism            |
| [project-docs.md](docs/contributing/project-docs.md)                 | project plans, progress notes, lifecycle               |
| [ponytail.md](docs/contributing/ponytail.md)                         | the pre-code frugality ladder, persona intensities     |
| [evidence-discipline.md](docs/contributing/evidence-discipline.md)   | verified-vs-assumed claims, cite-don't-claim returns   |

## GitHub Actions

Workflows live in `.depot/workflows/` (GitHub Actions syntax, run on Depot CI). Follow
[github-actions-style.md](docs/contributing/github-actions-style.md) -- including its new-workflow
checklist -- whenever you add or touch one.

## Code review

One automated reviewer posts to a PR: Revision City, the repo's own GitHub App, which reviews each
push. The other tools below run locally and do not post PR comments.

- **Revision City (automatic, each push).** The app reviews a PR when it opens, gets a push,
  reopens, or becomes ready for review. Drafts, bot PRs, and authors who are not an owner, member,
  or collaborator get no automatic review. It posts inline comments and a summary comment, and runs
  the `Revision City` check. The check fails on a checked finding at `high` or above, when a chunk
  review fails, or when a file has a diff line longer than 5,000 characters. To clear it, resolve
  the threads, or click `Dismiss findings` on the check. Only a user who can push can do either. To
  review the current head again, add the `Revision City` label. Limits and design:
  [revision-city-reviews](docs/projects/revision-city-reviews/plan.md).
- **Built-in `/code-review` and `/security-review` (local).** Run on-demand before you push, as an
  inner-loop sanity pass. Do **not** pass `--comment` -- the PR reviewer owns posted comments, and
  double-posting the same diff is noise and double model spend.
- **`comment-review` (before you push).** The review of comments and documentation prose against
  [comment-style.md](docs/contributing/comment-style.md). Before each push that adds or edits a
  comment or Markdown prose, run it over the diff (PR workflow step 5). Run it without posting, for
  the same reason as the built-ins.
- **`/review` (Standards + Spec).** The holistic on-demand review: does the branch follow the repo's
  documented standards, and does it match the originating issue/PRD?
- **`/better-interface` (interface review, local).** The cross-discipline interface review over a
  screen, flow, or feature -- accessibility, layout, copy, typography, color, and polish
  consolidated into one ranked report. See
  [interface-style.md](docs/contributing/interface-style.md).

### Answering Revision City findings

Each push starts a new paid review. So fix only the findings that the PR owner picks. Put those
fixes in one push.

After the push, reply in the review thread of each finding that you addressed:

- **Fixed.** Give the commit and one sentence about the change, for example "Fixed in 442b8ac: the
  comment above `coverage.include` now names `src/semantic-diff/lib`."
- **Not fixed.** When the PR owner chooses to leave a finding, give the reason in one or two
  sentences.

Then resolve each thread that you replied in. When a user who can push resolves all of its threads,
the `Revision City` check passes. So if a finding is not fixed and the PR owner did not choose to
leave it, do not resolve its thread. GitHub resolves a thread through the `resolveReviewThread`
GraphQL mutation.

## Project lifecycle

Project directories under `docs/projects/<name>/` are working notes, not history. When a project
completes, capture it in `docs/changelog/` and delete the directory. Full rules in
[project-docs.md](docs/contributing/project-docs.md); when a task needs a human instead, file a
GitHub issue per [docs/agents/issue-tracker.md](docs/agents/issue-tracker.md).

## Licensing

[LICENSE.md](LICENSE.md) is the map: code is dual-licensed MIT OR Apache-2.0, `docs/` is CC0-1.0,
and blog content is CC-BY-4.0. License texts are named `LICENSE.<SPDX-identifier>.md`. When adding a
project that carries a `package.json`, set `"license": "(MIT OR Apache-2.0)"`; for a `Cargo.toml`,
set `license = "MIT OR Apache-2.0"`; in both cases copy the root [LICENSE.MIT.md](LICENSE.MIT.md)
and [LICENSE.Apache-2.0.md](LICENSE.Apache-2.0.md) into the package directory so it stands alone.
Third-party, vendored, or course-derived code keeps its original license -- record the attribution
in a `NOTICE.md` beside it (see
[workspaces/web-apps/apps/revision.city/NOTICE.md](workspaces/web-apps/apps/revision.city/NOTICE.md))
and list the exception in [LICENSE.md](LICENSE.md). Contributions are accepted under the dual
license per its Contributions section.
