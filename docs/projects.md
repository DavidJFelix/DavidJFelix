# Projects

Ongoing projects and their documentation.

The portfolio is organized around **apps**: every app in `apps/` has a persistent _umbrella_ project
(vision, current state, roadmap), and high-value efforts spin out from those umbrellas as focused,
ephemeral task projects or GitHub issues. App umbrellas don't "close" — they're living roadmaps;
task projects close and are captured in the [changelog](changelog/). Cross-cutting and
infrastructure work sits below the apps it serves. Reorganized 2026-06-19 (project-per-app
revision); last reviewed 2026-06-29 (portfolio status review). Current active focus: **djf.io
content + polish**.

Status legend:

- App umbrellas: **Built-out** / **Functional** / **Placeholder** / **Idea**
- Task projects: **Active** / **Blocked** / **Parked** / **Deferred**

## Apps

The product surface. Ordered by where the next valuable work is — content polish → domains & layouts
→ LLM features.

### Built-out & functional (real substance — polish first)

#### [djf.io](./projects/djf-io/plan.md)

Personal site + blog; the most built-out app. Live with content, search, and feeds. Drives two child
projects: visual/UX polish and the writing.

**Status**: Built-out · spin-outs: [blog-content](./projects/blog-content/plan.md),
[blog-style-improvement](./projects/blog-style-improvement/plan.md)

#### [calendar-visualizer](./projects/calendar-visualizer/plan.md)

Interactive full-year calendar overlaying weekends/holidays/custom phases. Functional and
unit-tested. Staying on `workers.dev` intentionally until the product is defined — the near-term
work is deciding what it actually does, then user-configurable data.

**Status**: Functional

#### [ravrun](./projects/ravrun/plan.md)

Marathon / endurance training-plan generator + visualizer. Live on ravrun.com + rav.run. The plan
engine landed 2026-07-01 (Riegel paces, phased progressive-mileage generator, feasibility checker —
TDD, coverage-gated); next is the form UI + URL state replacing the hardcoded demo grid.

**Status**: Functional

#### [davidjfelix.com](./projects/davidjfelix-com/plan.md)

Minimal personal identity landing — name, bio, profile links — pointing at djf.io. Real but
intentionally small.

**Status**: Real, minimal

### Functional, gated

#### [forzamonica.com](./projects/forzamonica-com/plan.md)

Headless Shopify storefront (TanStack Start + Panda/Ark on Workers, wired against mock.shop).
Scaffold complete; production blocked on two human tasks (Shopify store + token, domain
registration) filed as issues.

**Status**: Functional · Blocked (human tasks)

#### [f311x](./projects/f311x/plan.md)

Small chat app / agent playground on Cloudflare (TanStack Start, Alchemy v2). Production restored
and verified; next is swapping the echo stub for a real model — which must sit behind auth first
(mechanism TBD).

**Status**: Functional

#### [alchemy-state-viewer](./projects/alchemy-state-viewer/plan.md)

Read-only dashboard for alchemy-effect deployment state (SvelteKit + Panda/Ark on Workers). Browses
the alchemy Cloudflare state store — stacks, stages, resource state, outputs — with secrets masked
server-side; deploys behind Cloudflare Access. Dark until Access + worker secrets are set.

**Status**: Functional · Blocked (human secrets) · spin-outs:
[alchemy-state-viewer-previews](./projects/alchemy-state-viewer-previews/plan.md) (parked)

### Placeholders (live domains; basic layout is the near-term)

#### [monicandavid.com](./projects/monicandavid-com/plan.md)

A couple's blog for Monica & David. Basic landing shipped; the actual posts are the next phase.
Accounts groundwork is in (D1 user schema, session-token contract, a gated `/admin`); the Google
sign-in flow and the D1 binding come next.

**Status**: Placeholder

#### onvibes.org

A showcase of "vibecoded" apps plus a builder toolchain to create them, rebuilt as a TanStack Start
app with TanStack AI as the agent framework (plan doc retired with the Flue removal; a new one lands
when the builder work is picked up). Text chat through OpenRouter is wired (`/api/chat`, in-memory
conversations, no database yet); the site, endpoint included, sits behind Cloudflare Access. Backlog
(2026-12-17): add a sign-in check in the app. Access is the only guard on `/api/chat`, so a removed
Access rule would make the paid model endpoint public.

**Status**: Placeholder

#### [revision.city](./projects/revision-city/plan.md)

A centralized version-control service for managing reviews and diffs. The diffs half is live: a
GitHub diff viewer (ported from Pierre's diffshub) under `/diffs`. Automated pull request reviews
are built; see revision.city Reviews below. Local setup:
[the app's README](../workspaces/web-apps/apps/revision.city/README.md).

**Status**: Functional

#### [startchi.com](./projects/startchi-com/plan.md)

An ecosystem for Chicago / Midwest startups — directory, signal boost, org hub, identity. Live
placeholder.

**Status**: Placeholder

#### [pkg.dog](./projects/pkg-dog/plan.md)

A focusing-lens package manager: tree-shakes published ESM/TS packages into independent parts and
republishes them so downstream users can ignore irrelevant alerts and upgrade types safely. Live
placeholder on premium domains; the deep build is a research effort.

**Status**: Placeholder

#### [battleground](./projects/battleground/plan.md)

A very simple battleground game in Rust + Bevy. Web first (battleground.davidjfelix.com), then
native macOS and Windows builds.

**Status**: Placeholder

## Cross-cutting

Span every deployed app.

### [Theme Switcher Unification](./projects/theme-switcher-unification/plan.md)

Bring every app's light/dark/system switching to the revision.city quality bar behind one shared
contract (storage key, DOM classes, pre-paint bootstrap, a11y semantics); then extract the
hand-rolled core into a standalone package.

**Status**: Active

### [OpenGraph Rollout](./projects/opengraph-rollout/plan.md)

Give every public app a real share card on the contract djf.io already meets: an absolute 1200x630
`og:image` rendered at request time on the app's Worker by the shared renderer, `og:url` plus a
canonical link, and `twitter:card`. Implemented on one branch; closes after merge and a first-deploy
check of the Workers CPU budget.

**Status**: Active (in review)

## Infrastructure & hygiene

Repo plumbing. Real work, but lower priority than moving the apps forward.

### [Depot Caching Strategy](./projects/depot-caching-strategy/plan.md)

Replaced hand-maintained CI path filters with graph-computed work selection. Executed 2026-08-02:
`apps/` + `packages/` moved into one bun workspace at `workspaces/web-apps/`, Turborepo owns the
task graph and caching, and 45 workflow files became 15 (one CI workflow plus affected-driven
preview/deploy matrices). Supersedes the path-filter half of CI Pipeline Efficiency. Remaining:
verify Depot Cache credentials, `--affected` on Depot checkouts, and the first preview/deploy
cycles.

**Status**: Active (post-merge verification)

### [CI Pipeline Efficiency](./projects/ci-pipeline-efficiency/plan.md)

Make CI trigger only the workflows a change can affect (better path filtering, not concurrency), and
cache the steps that start cold — the bun install cache, and the blocking web-session Playwright
install. The path-filtering half is superseded by Depot Caching Strategy if that plan is adopted.

**Status**: Active

### [Bun Migration](./projects/bun-migration/plan.md)

Replace pnpm with bun as the package manager and script runner across `apps/`. Executed 2026-08-01
after the feasibility spike: all 12 apps moved (bun.lock, trustedDependencies, bunfig cooldown, mise
tasks), CI workflows and composite actions rewritten, the pnpm toolchain pin dropped, and the docs
swept. Vitest stays the test runner, invoked via `bun run test`. Remaining: watch the first
post-merge CI + preview/deploy cycles and the first Renovate PR, then close into the changelog.

**Status**: Active (post-merge verification)

### [Renovate Rollout](./projects/renovate-rollout/plan.md)

Extend Renovate repo-wide (npm + mise + Cargo + lockFileMaintenance), revisit gated auto-merge, and
retire the bespoke freshness skill + cron once coverage is proven.

**Status**: Active

### [revision.city Reviews](./projects/revision-city-reviews/plan.md)

Turn revision.city into a standalone GitHub App reviewer. It replaced Warden on 2026-12-03. A
webhook starts each review, a Cloudflare Workflow runs it, and D1 saves each chunk's result.
OpenRouter serves the models. The review engine and the GitHub App wiring are built, and the
one-time setup in #790 is done. Next: a move of the model work to a coding harness. The harness is
OpenCode in a Durable Object. It is a Worker of its own, `revision-city-harness-opencode`, in
`workspaces/harnesses/opencode/`, and it has no public host.

**Status**: Active

### [Lint/Format Loose Ends](./projects/lint-format-loose-ends/plan.md)

The concrete residual of the closed linter-formatter standardization: format all of `docs/` + add a
Prettier guard, rename `.config/cspell.json` → `.jsonc`, and fold the legacy JS dirs into the
standard.

**Status**: Active

### [Type-Aware JS Plugin Rules](./projects/type-aware-js-plugin-rules/plan.md)

The TanStack lint rules that read the TypeScript type checker: Query's `no-void-query-fn`, Router's
`prefer-structural-sharing`, and the Start plugin. Turn them on when oxlint gives its JS plugins
type information.

**Status**: Blocked (on oxlint)

## Parked

Local-machine work; no agent path until David sits down at his machine.

### [Dotfiles Overhaul](./projects/dotfiles-overhaul/plan.md)

Migrate shell from omz to fish, add nushell/jj/starship config, sync local state back into repo,
audit packages.

**Status**: Parked

### [Setup Warp](./projects/setup-warp/plan.md)

Install the Warp CLI and explore using it.

**Status**: Parked

### [Update Warp Config](./projects/update-warp-config/plan.md)

Pull configuration items from dotfiles into Warp and sync Warp-native config back into the repo.
Depends on Setup Warp + Dotfiles.

**Status**: Parked
