### fix(tooling): stop harness deploys on root package.json and bun.lock changes

The harness deploy no longer runs when a push changes only the root package.json or bun.lock. A
harness installs and builds from its own package.json and bun.lock, so the root files cannot change
the deployed Worker. A deploy resets the running `ReviewAgent` objects, and their asks fail. On
2026-12-21, 17 pushes deployed the harness between 12:04Z and 14:22Z. Only 4 changed harness files,
and 12 changed only the root package.json or bun.lock. 17 harness asks failed in resets after two of
those 12 deploys (#1408 and #1410). CI harnesses keeps both root files, because the harness lint and
format checks use the root tools.
