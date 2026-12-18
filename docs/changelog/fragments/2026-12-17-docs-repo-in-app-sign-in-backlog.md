### docs(repo): add in-app sign-in to the backlog of two apps

onvibes.org and alchemy-state-viewer have no sign-in of their own. Cloudflare Access guards both. A
check on 2026-12-17 found the Access login at every address that serves the two apps. So Access
stays the only guard for now. Each app now has a backlog item for a sign-in check in the app. The
items are in the onvibes.org entry of `docs/projects.md` and in the alchemy-state-viewer plan.
