### fix(tooling): skip preview deploys on pull requests from forks

A pull request from a fork gets no secrets, so its preview deploy would fail with a red check that
the contributor cannot fix. The web-apps, battleground, and f311x preview workflows now skip a fork
pull request, as the screenshot bot already does. Previews of pull requests from branches in this
repository do not change.
