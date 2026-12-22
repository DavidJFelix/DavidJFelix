# Testing

## Test style

- **Co-locate tests** with the file under test. Unit: `xxx.test.ts` next to `xxx.ts`. E2E:
  `xxx.e2e.test.ts` next to the source.
- **No `describe` blocks**. Flatten tests to top-level -- see
  https://kentcdodds.com/blog/avoid-nesting-when-youre-testing. Do not add `describe` even for
  "grouping". If a test needs context, put it in the test name. Enforced by oxlint
  `vitest/max-nested-describe` (max 0) and `vitest/no-hooks` in the root `.oxlintrc.jsonc`, and by
  their `playwright/` versions in `*.e2e.test.ts` files.
- **Avoid `beforeEach`/`beforeAll`/`afterEach`/`afterAll`** unless a framework requires it. Prefer
  top-level setup (top-level `await` for async), inline setup inside each test, or a small named
  helper called from each test. Hooks hide control flow and make tests harder to read.
- **Parameterize instead of copy-pasting.** When several tests differ only in inputs and expected
  outputs, use a top-level `test.each` (vitest and `bun:test` both support it) over a case table.
  The table rows carry the case names -- this replaces `describe` grouping, it doesn't excuse it.
- **Given/when/then bodies, minimal setup.** Each test reads as: the givens (a few `const`s), the
  action, the assertions -- in that order, no nesting, nothing the test doesn't use. If setup needs
  more than a few lines, extract a named helper and call it from the test.
- **Property-based and fuzz where the input space warrants it.** A parser, codec, or invariant
  (`decode(encode(x)) === x`) deserves generated inputs, not three hand-picked ones:
  [fast-check](https://fast-check.dev/) in TypeScript, `proptest` / `cargo-fuzz` in Rust. Keep
  example-based tests alongside for the known edge cases.
- **For tests inside `src/pages/` (Astro routing constraint)**: prefix with `_` (e.g.
  `_index.e2e.test.ts`). Astro treats every `.ts` in `src/pages/` as an endpoint; the underscore is
  its built-in escape hatch. Outside `src/pages/`, no prefix.

## Runtime checks: smoke and e2e

Build-time checks (typecheck, lint, unit, build) can't catch an app that builds green but is broken
at runtime (f311x shipped that way on 2026-06-11). Every **deployed** app gets a canonical runtime
gate -- a `smoke` script, run through turbo and never cached:

- **Contract**: `mise run smoke` (declares `depends = ["build"]`) boots the app's _production build_
  locally and asserts the critical path serves -- each key route returns 200 as a complete document
  with no dev-mode entry, and every JS and CSS file it names serves as a file; an app with a backend
  also exercises it (f311x POSTs the chat endpoint and requires the echo stream). Deterministic and
  secret-free, so it runs on every PR. The contract and the runner live in
  [`@davidjfelix/smoke`](../../workspaces/web-apps/packages/smoke/README.md); each app's
  `bin/smoke-local.ts` only calls `runLocalSmoke` with its port, routes, boot, and extra checks.
- **Boot per stack** (`vitePreview`, `astroPreview`, `wranglerDev` in `@davidjfelix/smoke/local`):
  static Astro -> `astro preview`; Vite SPA -> `vite preview`; Cloudflare Worker / SSR ->
  `vite preview` or `astro preview` too, because the Cloudflare plugins make them serve the built
  worker in workerd from `.cloudflare/output` (`astro preview` also takes `--ignore-lock`, so it
  stays in the foreground under an agent); Nitro and Alchemy apps -> `wrangler dev` on the built
  worker. A boot runs the preview **binary directly** (`node_modules/.bin/...`), not via `bun run`
  -- killing the runner wrapper doesn't cascade to the server, so it outlives teardown and holds the
  port.
- **Knobs**: `SMOKE_*` env vars (URLs / routes / port) keep the same checks pointable at a local
  boot now and a per-PR preview deploy later.
- **CI**: a `smoke` job per deployed app, mirroring the `vitest` job.
- **e2e** (Playwright, `*.e2e.test.ts`) is the heavier browser-based layer for hydration /
  interaction / visual regression; optional per app, and a superset of smoke (see `djf.io`).
- **Component tests** (`*.test.tsx`) render in real Chromium through Vitest browser mode
  (`@vitest/browser-playwright` + `vitest-browser-react`), not jsdom, so they can assert layout,
  focus, and scrolling -- see `onvibes.org`'s `vitest.config.ts` for the two-project split. The
  browser project needs Chromium on the runner: the `ci-web-apps` check job runs `setup-playwright`
  for it.
- **File names pick the environment.** An app that splits its tests into Vitest projects matches
  each project by file name, not by an environment comment in the file. revision.city runs
  `*.test.tsx` and `*.dom.test.ts` in jsdom and the other `*.test.ts` files in node.

## Coverage and the monorepo aggregator

- Apps with real unit-testable logic gate it with **vitest v8 coverage scoped to the logic** -- not
  UI / route / worker glue, which smoke + e2e cover. Set `coverage.include` to the tested modules
  (e.g. `src/lib/**`) and `coverage.thresholds` as a ratchet at / just under current, and run the
  unit task with `--coverage` so CI enforces it. f311x and djf.io are wired (100% on their logic);
  calendar-visualizer and forzamonica.com follow the same recipe. (Under Astro's `getViteConfig` the
  per-file `text` table renders empty -- cosmetic; `text-summary` and threshold enforcement work.)
- **`mise run test` / `mise run check` at the repo root** fan the task out to every workspace member
  (`turbo run`) -- complementing the per-app, path-filtered CI. They run each app with `CI=true` so
  tools behave CI-faithfully (no watch modes or TTY prompts).
- **`mise run check:all`** is the one command that verifies the whole repository. It runs
  `mise run check`, the harness checks (each harness keeps its own install root, so turbo does not
  reach it), and the repo-root, Markdown, spelling, and Rust checks. The web-app smoke
  (`mise run smoke`) and the e2e suites stay separate commands.
