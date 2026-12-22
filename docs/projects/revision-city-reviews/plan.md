# revision.city Reviews

Make revision.city a standalone automated code reviewer. It is a GitHub App that reviews every pull
request on the repositories that install it. It posts findings as inline review comments, and it
replaced Warden in this repository on 2026-12-03. This project started as part of
[revision.city](../revision-city/plan.md).

## Goals

- **Triggered by GitHub events, not CI.** A webhook starts the review; no CI job runs it.
- **No configuration and no user-facing CLI.** Reviewers, severities, and thresholds are part of the
  product.
- **Re-runs cost only what changed.** The app saves the model's answer for each chunk review. A
  re-run after a push pays only for a chunk review that has no saved answer, or whose tools read a
  path that changed. A push that adds or removes a file changes the file list in every prompt, so
  each chunk review pays again. An edit to the title or description starts no review, but it changes
  every prompt, so the next review pays again for each chunk review. A change to an `AGENTS.md` file
  on the base branch makes each chunk review under that file pay again.
- **OpenRouter for models.** The model is an operator secret (`REVIEW_MODEL`), not a repository
  setting.
- **Works for any installation, runs only here for now.** Code takes the installation and repository
  from the event; an allowlist limits it to `DavidJFelix/DavidJFelix` until billing exists.
- **Clean-room.** Warden's behavior is the reference: per-hunk review, a severity gate, and inline
  findings. Its source is FSL-licensed. So none of it is read or copied, and the code does not name
  it.

## Design

- **Engine** (`src/reviews/lib/`):
  1. Split each file's patch into chunks of up to 200 diff lines.
  2. Run three reviewers (security, correctness, comments) on each chunk.
  3. Check each finding that would post with a second tool loop, at most 5 for each chunk review.
     The check must quote the lines that show the problem. A finding that it rejects is not checked,
     so it is not posted. When a check fails or does not parse, the review does not post its
     finding. The chunk review is not saved, so the next run checks it again.
  4. Map findings back to new-file lines. When findings end on the same line, keep the most severe.
  5. Report checked findings at `medium` and above. Fail on a checked finding at `high` and above,
     when a chunk review fails, or when a file has a diff line longer than 5,000 characters.
- **Chunk-local line labels.** The prompt numbers lines from 1 inside the chunk, not by file line. A
  chunk that only moves in the file, for example after a rebase, keeps its text and its saved
  result. A push that grows or shrinks a hunk above it in the same file can still move the chunk
  boundaries.
- **Tools.** Each reviewer can call `read_file`, `list_directory`, and `read_definition` on the pull
  request's head commit, for up to 4 rounds in each chunk review. The tools read through the GitHub
  API, so the Worker needs no container. `read_definition` uses the Lezer entity extractor of the
  Symbols tab, not a code index.
- **Answer tool.** A reviewer with tools answers through a `submit_answer` call. On the last round,
  `submit_answer` is the only tool, and the model must call it. A text answer is still accepted.
- **Agent guides.** The system prompt of each chunk review has the root `AGENTS.md` and the
  `AGENTS.md` nearest to the chunk's file. Each guide stops at 12,000 characters, and all of them
  together at 50,000, so the step result stays under 1 MiB. The guides are read at the base commit,
  so a pull request cannot change the rules that review it. A pull request whose base is not the
  default branch gets no guides, because anyone who can push a branch can make it the base. When
  they cannot be read after the step's retries, the review runs without them. A document that a
  guide links to is read at the head, so the prompt calls it author text.
- **Saved results** in D1 (`chunk_reviews`, a drizzle schema with its migrations in `drizzle/`). The
  key is a SHA-256 of the scope, model, reviewer, system prompt, and user prompt. The user prompt is
  the pull request's title and description (at most 4,000 characters), the file list, then the
  rendered chunk. The GitHub App uses the installation as the scope. A saved result records each
  path that its tools read, with the path's object id. A run uses the result again only while each
  of those paths keeps its id.
- **Runner: Cloudflare Workflows.** The webhook route (`/api/github/webhook`) verifies the signature
  and the allowlist, starts a Workflow instance, and returns 202 inside GitHub's 10-second window.
  The instance creates a `Revision City` check run and lists the files. It reviews the chunks in
  durable steps of 3 chunk reviews, because Cloudflare keeps at most 1 MiB for each step result. A
  retry pays only for the chunk reviews that failed. Then, when there are new findings, the instance
  posts them as inline comments in one review. Last, it completes the check run. When the pull
  request closes or gets a new head, the instance posts nothing and marks the check run neutral.
  Queues are not used: the Workflow already gives retries and fan-out.
- **Triggers.** These actions of a `pull_request` event start a review: `opened`, `synchronize`,
  `reopened`, and `ready_for_review`. Each review costs model tokens, so drafts, pull requests that
  bots open, and authors who are not an owner, member, or collaborator get no automatic review.
  Adding the `Revision City` label starts a review of any open pull request, at its current head.
  The review removes the label, so adding it again starts another review.
- **Untrusted text.** The pull request's author can steer the reviewers, so the prompts treat the
  title, the description, the diff, and the files as text to review. In posted text, a zero-width
  space goes after `@`, `#`, `GH-`, `<`, the `&` of an entity, and the `]` of `](` and `]:`. So
  model text and file paths cannot mention users, reference issues, add HTML, or show an image or a
  link whose text hides its address. A link shows as its Markdown source, and its address stays a
  link that shows its host. Links to github.com go through redirect.github.com, so they do not show
  in the timeline of the linked issue. A suggestion and the quoted lines of a proof keep their text:
  each goes into a code block whose fence the app writes, so the text stays code. The check run is
  not a security gate by itself.
- **Posted comments.** Each comment starts with a fingerprint, and a run does not post a finding
  again on a line where the app already posted it. The suggestion goes before the finding's body, so
  a code block that the body leaves open cannot take in the suggestion. The proof from the check of
  the finding goes after the body, in a folded `Proof` section. The section lists each quote with
  its claim, its file, and the quoted lines, and then the conclusion. The code block of the quoted
  lines names the language of the file, so GitHub highlights the lines. When the app knows the file
  at the reviewed commit, the app writes a link to the file at that commit. Other paths show as
  text. For a quote from the diff, the app finds the lines in the diff, and the link goes to them.
  For a file that the check read, the link uses the line numbers from the check. When the body has
  three or more backticks or tildes in a row, a closing fence in an HTML comment goes before the
  section. Then an open code block of the body cannot take in the section. The same goes after the
  conclusion, so its open code block cannot take in the end of the section.
- **Clearing the check.** A check run that failed only on findings gets the external id
  `resolvable-findings`. When every Revision City thread on lines that the head still has is
  resolved by a user who can push, the check run passes, with `Resolved:` before its title. A thread
  that opens again fails it again. The app gets these changes from the `pull_request_review_thread`
  event, so its webhook must subscribe to "Pull request review thread". A review whose findings are
  all in resolved threads from an earlier run also passes. A failed chunk review or a too-long line
  has no thread, so it keeps the check red. A failed check run also shows a `Dismiss findings`
  button. When a user who can push clicks it, the app gets a `check_run` event with the
  `requested_action` action, and the check run passes, with `Dismissed:` before its title and the
  external id `dismissed`. Resolved threads no longer change a dismissed check run. The webhook must
  subscribe to "Check run" for the button.
- **Summary comment.** Each pull request has one `## Revision City` comment, with one section for
  each run. A run edits the comment in place. Before the edit, the run takes a lock in D1
  (`summary_comment_locks`, migration `drizzle/0001_summary-comment-locks.sql`) with a lease of 60
  seconds, so two runs cannot overwrite each other.
- **Limits.** For each pull request, at most 150 chunks and 700,000 bytes of paths and patches get a
  review. A file whose diff is longer than 1,500 lines, or has a line longer than 5,000 characters,
  gets no review, and a chunk stops at 40,000 characters of diff text. A file with such a long line
  also fails the check, because the line can hide a change. One review posts at most 50 new
  comments. The check run lists every finding, and it cuts its text at 65,000 characters, below
  GitHub's limit of 65,535.

## Phases

1. **Review engine.** Chunking, reviewer prompts, OpenRouter client, saved results, and
   `mise run review` to print findings for any PR from a terminal. Done in this project's first PR.
2. **GitHub App wiring.** The tool loop, the webhook route, the Workflow, installation tokens, the
   posted review, the check run, and the `Revision City` label, built as a series of small PRs. It
   needs the one-time setup in #790: the D1 database and its migrations, the app's permissions and
   webhook, and the secrets.
3. **Retire Warden.** Done 2026-12-03, without the planned run of a few PRs where both reviewers
   agree: Warden had run only on its label since 2026-11-02. Its workflow, `warden.toml`, its
   summary script, and the `@sentry/warden` package are deleted, and the Review Consolidation
   project is closed.

Later: a manual review request that can go over the 1,500-line limit, then billing per installation,
then open the allowlist. `REVIEW_MODEL` is not secret, so it becomes a plain variable instead of a
secret, and later a config value.

## Harness reviewer

The review moves from its own tool loop to a coding harness. The harness is OpenCode, and the
Cloudflare Agents SDK (`agents/harness/opencode`) runs it in a Durable Object. The model is DeepSeek
V4.1 Flash on OpenRouter. When `REVIEW_MODEL` names the same model, a comparison with the tool loop
measures only the harness.

- **A Worker and an install root of its own.** The harness is the Worker
  `revision-city-harness-opencode`, in `workspaces/harnesses/opencode/`. That directory has its own
  `package.json` and `bun.lock`, and it is not a part of the web-apps workspace. More harnesses are
  planned, each in its own directory there, so that a harness does not move the versions of another
  harness or of the apps. The Worker has no public host. revision.city will call its `ReviewAgent`
  Durable Object through a binding.
- **Not in the `revision-city` Worker.** On 2026-11-16, the Workers runtime parsed each module of a
  Worker when the Worker started, also a module that no code imports. OpenCode adds 23 MiB. In a
  local measurement, the `revision-city` Worker with OpenCode parsed for about 555 ms at each start,
  and without OpenCode for about 190 ms. Since compatibility date 2026-12-01, a module compiles at
  its first import, so a dynamic import now keeps OpenCode out of the start.
- **The model provider is the one in OpenCode.** The provider in the Agents SDK
  (`agents/models/opencode`) needs a package that OpenCode included only until 2.2.0. Thus the
  Worker uses the OpenRouter provider of OpenCode with the `OPENROUTER_API_KEY` secret.
- **OpenCode loads on the first prompt.** The vite build puts OpenCode in modules of its own, which
  the harness imports at the first prompt. Cloudflare counts the compile of the modules that load at
  start, and it allows 1 second. The start modules are 206 KiB. Before, wrangler put OpenCode in the
  one start module, and from 2026-12-14 to 2026-12-19 the start took a median of 390 ms.

Steps, each a small PR:

1. **Harness Worker.** The `ReviewAgent` Durable Object, which answers one prompt and reports the
   tokens and the cost. A smoke test sends a prompt through OpenCode to a local model server. Done.
2. **Live proof.** revision.city binds `ReviewAgent` and sends one probe prompt in each review run.
   It logs the answer as a `review agent probe` event, and the review does not use the answer. The
   probe gets an answer only after the harness Worker has the `OPENROUTER_API_KEY` secret. Done.
3. **Reviewer tools.** The tools of OpenCode need a local disk and a shell, so the model does not
   get them. The caller sends the system prompt, the tool definitions, and a callback with each
   request. The model sees only that system prompt and those tools. The callback runs each tool call
   in the caller, so the harness does not know GitHub. A review takes its answer from a
   `submit_answer` call that the callback keeps, and the final text is only a fallback (see step 4).
   A session whose caller is gone stops before its next model call. The revision.city probe sends
   the three read tools of the reviews for the head commit and asks the model to call one. Done.
   From 2026-12-03 to 2026-12-05, 14 probes in production got an answer after one tool call, with a
   median cost of $0.00018 and a median time of 5.4 seconds.
4. **Reviews through the agent.** A chunk review and a check of a finding ask the model through one
   function type, `AskModel`, and the setting `REVIEW_ENGINE` selects its maker. With `tool-loop`,
   the tool loop asks the model and the probe runs as in step 3. With `harness`, each review run
   asks one `ReviewAgent`, which has the name of the Workflow instance, and the probe does not run.
   A failed call to the agent makes the step try again. An answer that is missing, has the wrong
   shape, or comes after 5 minutes is final. A chunk review that the harness saved does not answer
   for the tool loop, and the keys of the tool loop did not change. In a local run across the two
   Workers, the harness reviewed a small diff, and its finding went through the check of findings.
   Done. On 2026-12-13, production used `harness` for its first reviews. In the first run, 6 of 24
   chunk reviews failed: answers after the step limit were text, not JSON, one answer was a usage
   limit message, and two answers had one character. Production went back to `tool-loop` until the
   harness answers are fixed. The fix: as in the tool loop, the model sends its answer in a
   `submit_answer` call, which the callback keeps. The final text is only a fallback. After 10 tool
   calls or 48,000 characters of tool output, the tool results tell the model to submit. A tool
   result ends the turn at the answer, at the third model call with a read that a budget refuses,
   and at the third model call with a `submit_answer` call with no answer, so the turn never gets to
   OpenCode's step limit (16). The harness sends the number of the model call with each tool call,
   because one model call can make several tool calls. As in the tool loop, once a budget is used up
   the next model call has only `submit_answer` and must call it (`onlyTool`). The `agent call`
   event tells where the answer came from and how the turn ended, and an ask without an answer is a
   failure in it. To prove the fix before the harness posts, production uses `shadow`: the tool loop
   posts the review, and then the harness reviews the same chunks. The harness logs its result and
   adds one line with its findings and cost to the summary comment (see step 5).
5. **Comparison.** Findings, cost, and time for the harness and the tool loop on the same pull
   requests. The events `shadow chunk review` and `shadow review` of shadow mode give these numbers
   for each pull request that production reviews, so no replay of past pull requests is needed.
6. **Delete the tool loop.**

## Open questions

- Whether the comments reviewer should read the repository's own comment style guide when one exists
  (this repository's `comment-review` skill is stricter than the generic reviewer).
- Backlog (2026-12-18): decide the data retention and the database design for the review data. D1 is
  a temporary home, and David intends to use more than one database later. Until that decision,
  nothing deletes old rows of `chunk_reviews`. On 2026-12-17 the database held 14 MB and grew about
  7 MB a month; D1 allows 10 GB on the paid plan. The summary lock, which writes its holder and then
  reads it, is part of the same decision.
