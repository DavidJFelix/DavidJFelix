### feat(tooling): one screenshot refresh bot for every app with baselines

The `update-snapshots` label on a PR now refreshes the Playwright baselines of all the apps that the
PR touches, not only djf.io and forzamonica.com. One workflow, `bot-update-snapshots.yml`, replaces
the two copies. It picks the apps by the rule the previews use, from a new `snapshots` field in the
registry of `bin/plan-affected-apps.ts`. A test keeps that field equal to the apps that have
baselines. Each app refreshes in its own job with a read-only token and sends its changed baselines
as a patch. A separate job commits only files in the baseline folders of the planned apps and pushes
one commit. Its comment on the PR names the apps that changed, already matched, or failed. The old
comment told you to re-run the checks by hand, but on Depot CI the bot's push starts them. The
djf.io bot failed on every Depot CI run, because it did not build the app before the run.
