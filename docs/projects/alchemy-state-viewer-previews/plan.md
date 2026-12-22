# alchemy-state-viewer: per-PR previews

## Status

**Parked** (2026-07-21). Spun out of the initial app bring-up, where previews were deliberately
deferred: the shared `preview-wrangler` action hard-requires a Playwright screenshot suite
(`pnpm run test:e2e`), and the app shipped without one. Pick this up once the viewer is wired to the
real state store and UI changes start to churn.

## Goal

Every PR touching `apps/alchemy-state-viewer` gets a deployed preview URL, smoked and
screenshot-diffed, via the shared `.depot/actions/preview-wrangler` action -- the same rig
revision.city uses.

## Steps

- [ ] Minimal Playwright e2e suite: co-located `*.e2e.test.ts` (no `describe`, no hooks), starting
      with the home page -- assert the unconfigured setup panel renders and take the visual baseline
      there, since it is the one deterministic page.
- [ ] `playwright.config.ts` mirroring revision.city's dual-mode shape: `PREVIEW_URL` set (CI
      preview) means no local boot; unset means boot the production build locally. This app's local
      boot is `vite preview` on the built worker in `.cloudflare/output` (the same boot
      `bin/smoke-local.ts` uses).
- [ ] `test:e2e` / `test:e2e:update` package scripts and a `test:e2e` mise task with
      `depends = ["build"]`, matching the other apps.
- [ ] `cd-preview-alchemy-state-viewer.yml` calling `preview-wrangler` with
      `worker-name: alchemy-state-viewer`, path-filtered to the app + the action + `bin/**`.
- [ ] `snapshots: 'matrix'` in the app's entry in `bin/plan-affected-apps.ts` once baselines exist,
      so that the shared refresh bot (`bot-update-snapshots.yml`) covers it.

## Design note: previews inherit the worker's secrets and Access posture

`cf workers versions create` creates a version of the same worker, so once `ALCHEMY_STATE_*` are set
in production, preview versions serve real state too -- they must be covered by the same Cloudflare
Access policy as the production workers.dev route (Access on workers.dev can include preview URLs).
That in turn means the action's unauthenticated smoke/screenshot probes of `/` will see the Access
login redirect, not the app. The preview flow must handle that before this lands: authenticate the
probes with an Access service token (repo secret + `CF-Access-Client-Id`/`-Secret` headers), or
treat the Access redirect as "serving" for smoke and skip screenshots. Decide when picking this up;
the plan should not assume the secret-free bring-up state.

## Related

- Parent umbrella: [alchemy-state-viewer](../alchemy-state-viewer/plan.md)
- App location: `apps/alchemy-state-viewer/`
- Reference rig: `.depot/workflows/cd-preview-revision-city.yml`,
  `apps/revision.city/playwright.config.ts`, `.depot/actions/preview-wrangler/`
